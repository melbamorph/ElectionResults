import {
  CandidateResult,
  DashboardData,
  DisplaySection,
  ElectionId,
  ElectionSectionData,
  ElectionStatus,
  ElectionStatusRow,
  NormalizedRace,
  RaceConfigRow,
  RaceType,
  ReportingSummaryData,
  ResultRow,
  TurnoutRow,
  WardBreakdownRow,
  WardStatusRow,
  WardTurnoutBreakdownRow,
} from '../types';
import { appTheme } from '../theme';
import { parseBoolSafe, parseCsvObjects, parseIntSafe } from './csv';

const VALID_ELECTIONS: ElectionId[] = ['CITY', 'SCHOOL'];
const VALID_STATUSES: ElectionStatus[] = ['PENDING', 'COUNTING', 'REPORTED', 'FINAL'];
const VALID_RACE_TYPES: RaceType[] = ['office', 'ballot'];
const VALID_DISPLAY_SECTIONS: DisplaySection[] = ['POSITIONS', 'ARTICLES', 'QUESTIONS', 'AMENDMENTS'];

const RESULTS_HEADERS = ['election', 'race', 'ward', 'candidate', 'votes'];
const WARD_STATUS_HEADERS = ['ward', 'status'];
const ELECTION_STATUS_HEADERS = ['election', 'status'];
const TURNOUT_HEADERS = ['election', 'ward', 'ballots_counted', 'registered_voters'];
const RACE_CONFIG_HEADERS = [
  'election',
  'race',
  'race_type',
  'scope',
  'ward',
  'seats',
  'sort_order',
  'show_in_key_races',
  'enabled',
];
const WARD_RESULTS_HEADERS = ['election', 'display_section', 'race', 'ward', 'seats', 'display_order', 'candidate', 'votes'];
const CITYWIDE_RESULTS_HEADERS = ['election', 'display_section', 'race', 'seats', 'display_order', 'candidate', 'votes'];
const REPORTING_HEADERS = ['kind', 'election', 'ward', 'status', 'ballots_counted', 'registered_voters'];

const WRITE_INS_LABEL = 'Write-Ins';
const WRITE_INS_PATTERN = /^write[\s-]*ins?$/i;
const WARD_COLUMN_PATTERN = /^ward_(.+)$/i;

export interface WorkbookWardResultRow {
  election: ElectionId;
  display_section: DisplaySection;
  race: string;
  ward: string;
  seats: number;
  display_order: number;
  candidate: string;
  votes: number;
  write_in_winner_name?: string | null;
}

export interface WorkbookCitywideResultRow {
  election: ElectionId;
  display_section: DisplaySection;
  race: string;
  seats: number;
  display_order: number;
  candidate: string;
  votes: number;
  wardVotes?: Record<string, number>;
  write_in_winner_name?: string | null;
}

export interface WorkbookReportingData {
  electionStatuses: ElectionStatusRow[];
  wardStatuses: WardStatusRow[];
  turnout: TurnoutRow[];
}

function normalizeCandidateName(value: string): string {
  const normalized = value.trim();
  return WRITE_INS_PATTERN.test(normalized) ? WRITE_INS_LABEL : normalized;
}

function normalizeWriteInWinnerName(value: string | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function getDisplayCandidateName(candidate: string, isWinner: boolean, writeInWinnerName: string | null): string {
  if (candidate !== WRITE_INS_LABEL || !isWinner || !writeInWinnerName) {
    return candidate;
  }

  return `${WRITE_INS_LABEL} (${writeInWinnerName})`;
}

function assertElection(value: string, field: string): ElectionId {
  const normalized = value.trim().toUpperCase() as ElectionId;
  if (!VALID_ELECTIONS.includes(normalized)) {
    throw new Error(`Invalid election in ${field}: ${value}`);
  }
  return normalized;
}

function assertStatus(value: string, field: string): ElectionStatus {
  const normalized = value.trim().toUpperCase() as ElectionStatus;
  if (!VALID_STATUSES.includes(normalized)) {
    throw new Error(`Invalid status in ${field}: ${value}`);
  }
  return normalized;
}

function assertRaceType(value: string, field: string): RaceType {
  const normalized = value.trim().toLowerCase() as RaceType;
  if (!VALID_RACE_TYPES.includes(normalized)) {
    throw new Error(`Invalid race_type in ${field}: ${value}`);
  }
  return normalized;
}

function assertDisplaySection(value: string, field: string): DisplaySection {
  const normalized = value.trim().toUpperCase() as DisplaySection;
  if (!VALID_DISPLAY_SECTIONS.includes(normalized)) {
    throw new Error(`Invalid display_section in ${field}: ${value}`);
  }
  return normalized;
}

function normalizeWard(value: string): string {
  return value.trim().toUpperCase() === 'ALL' ? 'ALL' : value.trim();
}

function normalizeRaceGroup(value: string | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.trim();
  return normalized.length > 0 ? normalized : null;
}

function normalizeBallotLabel(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function deriveDisplaySection(raceType: RaceType, raceGroup: string | null, race: string): DisplaySection {
  if (raceType === 'office') {
    return 'POSITIONS';
  }

  const groupLabel = normalizeBallotLabel(raceGroup);
  const raceLabel = normalizeBallotLabel(race);

  if (groupLabel.includes('amendment') || raceLabel.includes('amendment')) {
    return 'AMENDMENTS';
  }

  if (groupLabel.includes('article') || raceLabel.includes('article') || groupLabel.includes('warrant') || raceLabel.includes('warrant')) {
    return 'ARTICLES';
  }

  return 'QUESTIONS';
}

function raceKey(election: ElectionId, race: string): string {
  return `${election}::${race}`;
}

function parseWardVotesFromRow(row: Record<string, string>, fieldPrefix: string): Record<string, number> | undefined {
  const wardVotes: Record<string, number> = {};

  for (const [column, rawValue] of Object.entries(row)) {
    const match = WARD_COLUMN_PATTERN.exec(column);
    if (!match) {
      continue;
    }

    const ward = normalizeWard(match[1]);
    const value = rawValue.trim();
    if (value.length === 0) {
      continue;
    }

    wardVotes[ward] = parseIntSafe(value, `${fieldPrefix}.${column}`);
  }

  return Object.keys(wardVotes).length > 0 ? wardVotes : undefined;
}

function sumWardVotes(wardVotes?: Record<string, number>): number {
  if (!wardVotes) {
    return 0;
  }

  return Object.values(wardVotes).reduce((sum, votes) => sum + votes, 0);
}

function raceTypeFromDisplaySection(displaySection: DisplaySection): RaceType {
  return displaySection === 'POSITIONS' ? 'office' : 'ballot';
}

export function parseResultsCsv(text: string): ResultRow[] {
  const rows = parseCsvObjects(text, RESULTS_HEADERS);
  return rows.map((row) => ({
    election: assertElection(row.election, 'results.election'),
    race: row.race,
    ward: normalizeWard(row.ward),
    candidate: row.candidate,
    votes: parseIntSafe(row.votes, 'results.votes'),
    wardVotes: parseWardVotesFromRow(row, 'results'),
    write_in_winner_name: normalizeWriteInWinnerName(row.write_in_winner_name),
  }));
}

export function parseWardStatusCsv(text: string): WardStatusRow[] {
  const rows = parseCsvObjects(text, WARD_STATUS_HEADERS);
  return rows.map((row) => ({
    ward: normalizeWard(row.ward),
    status: assertStatus(row.status, 'ward_status.status'),
  }));
}

export function parseElectionStatusCsv(text: string): ElectionStatusRow[] {
  const rows = parseCsvObjects(text, ELECTION_STATUS_HEADERS);
  return rows.map((row) => ({
    election: assertElection(row.election, 'election_status.election'),
    status: assertStatus(row.status, 'election_status.status'),
  }));
}

export function parseTurnoutCsv(text: string): TurnoutRow[] {
  const rows = parseCsvObjects(text, TURNOUT_HEADERS);
  return rows.map((row) => ({
    election: assertElection(row.election, 'turnout.election'),
    ward: normalizeWard(row.ward),
    ballots_counted: parseIntSafe(row.ballots_counted, 'turnout.ballots_counted'),
    registered_voters: parseIntSafe(row.registered_voters, 'turnout.registered_voters'),
  }));
}

export function parseRaceConfigCsv(text: string): RaceConfigRow[] {
  const rows = parseCsvObjects(text, RACE_CONFIG_HEADERS);
  return rows.map((row) => {
    const raceType = assertRaceType(row.race_type, 'race_config.race_type');
    const raceGroup = normalizeRaceGroup(row.race_group);

    return {
      election: assertElection(row.election, 'race_config.election'),
      race: row.race,
      race_type: raceType,
      display_section: deriveDisplaySection(raceType, raceGroup, row.race),
      race_group: raceGroup,
      scope: row.scope.trim().toUpperCase() === 'WARD' ? 'WARD' : 'CITYWIDE',
      ward: normalizeWard(row.ward),
      seats: parseIntSafe(row.seats, 'race_config.seats'),
      sort_order: parseIntSafe(row.sort_order, 'race_config.sort_order'),
      show_in_key_races: parseBoolSafe(row.show_in_key_races, 'race_config.show_in_key_races'),
      enabled: parseBoolSafe(row.enabled, 'race_config.enabled'),
    };
  });
}

export function parseWardResultsCsv(text: string): WorkbookWardResultRow[] {
  const rows = parseCsvObjects(text, WARD_RESULTS_HEADERS);
  return rows.map((row) => ({
    election: assertElection(row.election, 'ward_results.election'),
    display_section: assertDisplaySection(row.display_section, 'ward_results.display_section'),
    race: row.race,
    ward: normalizeWard(row.ward),
    seats: parseIntSafe(row.seats, 'ward_results.seats'),
    display_order: parseIntSafe(row.display_order, 'ward_results.display_order'),
    candidate: row.candidate,
    votes: parseIntSafe(row.votes, 'ward_results.votes'),
    write_in_winner_name: normalizeWriteInWinnerName(row.write_in_winner_name),
  }));
}

export function parseCitywideResultsCsv(text: string): WorkbookCitywideResultRow[] {
  const rows = parseCsvObjects(text, CITYWIDE_RESULTS_HEADERS);
  return rows.map((row) => {
    const wardVotes = parseWardVotesFromRow(row, 'citywide_results');
    const wardVoteTotal = sumWardVotes(wardVotes);
    const rawVotes = row.votes.trim();
    const explicitVotes = rawVotes.length > 0 ? parseIntSafe(rawVotes, 'citywide_results.votes') : wardVoteTotal;
    const votes = explicitVotes === 0 && wardVoteTotal > 0 ? wardVoteTotal : explicitVotes;

    return {
      election: assertElection(row.election, 'citywide_results.election'),
      display_section: assertDisplaySection(row.display_section, 'citywide_results.display_section'),
      race: row.race,
      seats: parseIntSafe(row.seats, 'citywide_results.seats'),
      display_order: parseIntSafe(row.display_order, 'citywide_results.display_order'),
      candidate: row.candidate,
      votes,
      wardVotes,
      write_in_winner_name: normalizeWriteInWinnerName(row.write_in_winner_name),
    };
  });
}

export function parseReportingCsv(text: string): WorkbookReportingData {
  const rows = parseCsvObjects(text, REPORTING_HEADERS);
  const electionStatuses: ElectionStatusRow[] = [];
  const wardStatuses: WardStatusRow[] = [];
  const turnout: TurnoutRow[] = [];

  for (const row of rows) {
    const kind = row.kind.trim().toUpperCase();

    if (kind === 'ELECTION_STATUS') {
      electionStatuses.push({
        election: assertElection(row.election, 'reporting.election'),
        status: assertStatus(row.status, 'reporting.status'),
      });
      continue;
    }

    if (kind === 'WARD_REPORTING') {
      const election = row.election.trim().length > 0 ? assertElection(row.election, 'reporting.election') : 'CITY';
      const ward = normalizeWard(row.ward);
      const status = assertStatus(row.status, 'reporting.status');

      wardStatuses.push({ ward, status });
      turnout.push({
        election,
        ward,
        ballots_counted: parseIntSafe(row.ballots_counted, 'reporting.ballots_counted'),
        registered_voters: parseIntSafe(row.registered_voters, 'reporting.registered_voters'),
      });
      continue;
    }

    throw new Error(`Invalid kind in reporting.kind: ${row.kind}`);
  }

  return {
    electionStatuses,
    wardStatuses,
    turnout,
  };
}

function buildCandidates(
  raceResults: ResultRow[],
  seats: number,
  raceType: RaceType,
  electionStatus: ElectionStatus,
): CandidateResult[] {
  const totalsByCandidate = new Map<string, number>();
  let writeInWinnerName: string | null = null;
  let hasExplicitWriteInsRow = false;

  for (const row of raceResults) {
    const candidateName = normalizeCandidateName(row.candidate);
    totalsByCandidate.set(candidateName, (totalsByCandidate.get(candidateName) || 0) + row.votes);

    if (candidateName !== WRITE_INS_LABEL) {
      continue;
    }

    hasExplicitWriteInsRow = true;
    if (row.write_in_winner_name) {
      writeInWinnerName = row.write_in_winner_name;
    }
  }

  if (raceType === 'office' && !hasExplicitWriteInsRow) {
    totalsByCandidate.set(WRITE_INS_LABEL, 0);
  }

  const totalVotes = Array.from(totalsByCandidate.values()).reduce((sum, value) => sum + value, 0);
  const sortedCandidates = Array.from(totalsByCandidate.entries())
    .map(([candidate, votes]) => ({ candidate, votes }))
    .sort((a, b) => {
      if (b.votes !== a.votes) {
        return b.votes - a.votes;
      }
      return a.candidate.localeCompare(b.candidate);
    });

  const canCallWinners = electionStatus === 'REPORTED' || electionStatus === 'FINAL';

  return sortedCandidates.map((item, index) => {
    const winnerSlots = raceType === 'office' ? seats : 1;
    let isWinner = canCallWinners && index < winnerSlots;
    if (item.candidate === WRITE_INS_LABEL && !hasExplicitWriteInsRow && item.votes === 0) {
      isWinner = false;
    }

    return {
      candidate: getDisplayCandidateName(item.candidate, isWinner, writeInWinnerName),
      votes: item.votes,
      percentage: totalVotes > 0 ? (item.votes / totalVotes) * 100 : 0,
      rank: index + 1,
      isLeader: index === 0,
      isWinner,
    };
  });
}

function buildWardBreakdownRows(byWard: Map<string, Map<string, number>>): WardBreakdownRow[] {
  return Array.from(byWard.entries())
    .sort((a, b) => Number.parseInt(a[0], 10) - Number.parseInt(b[0], 10))
    .map(([ward, candidateVotes]) => {
      const totalVotes = Array.from(candidateVotes.values()).reduce((sum, value) => sum + value, 0);
      const candidates = Array.from(candidateVotes.entries())
        .map(([candidate, votes]) => ({
          candidate,
          votes,
          percentage: totalVotes > 0 ? (votes / totalVotes) * 100 : 0,
        }))
        .sort((a, b) => {
          if (b.votes !== a.votes) {
            return b.votes - a.votes;
          }
          return a.candidate.localeCompare(b.candidate);
        });

      return {
        ward,
        totalVotes,
        candidates,
      };
    });
}

function buildWardBreakdownFromColumns(raceResults: ResultRow[]): WardBreakdownRow[] {
  const byWard = new Map<string, Map<string, number>>();

  for (const row of raceResults) {
    if (!row.wardVotes) {
      continue;
    }

    const candidateName = normalizeCandidateName(row.candidate);
    for (const [ward, votes] of Object.entries(row.wardVotes)) {
      if (ward === 'ALL') {
        continue;
      }

      if (!byWard.has(ward)) {
        byWard.set(ward, new Map<string, number>());
      }

      const wardCandidates = byWard.get(ward);
      if (!wardCandidates) {
        continue;
      }

      wardCandidates.set(candidateName, (wardCandidates.get(candidateName) || 0) + votes);
    }
  }

  if (byWard.size === 0) {
    return [];
  }

  return buildWardBreakdownRows(byWard);
}

function buildWardBreakdownFromWardRows(raceResults: ResultRow[]): WardBreakdownRow[] {
  const wardRows = raceResults.filter((row) => row.ward !== 'ALL');
  if (wardRows.length === 0) {
    return [];
  }

  const byWard = new Map<string, Map<string, number>>();
  for (const row of wardRows) {
    if (!byWard.has(row.ward)) {
      byWard.set(row.ward, new Map<string, number>());
    }

    const wardCandidates = byWard.get(row.ward);
    if (!wardCandidates) {
      continue;
    }

    const candidateName = normalizeCandidateName(row.candidate);
    wardCandidates.set(candidateName, (wardCandidates.get(candidateName) || 0) + row.votes);
  }

  return buildWardBreakdownRows(byWard);
}

function buildWardBreakdown(raceResults: ResultRow[]): WardBreakdownRow[] {
  const wardBreakdownFromColumns = buildWardBreakdownFromColumns(raceResults);
  if (wardBreakdownFromColumns.length > 0) {
    return wardBreakdownFromColumns;
  }

  return buildWardBreakdownFromWardRows(raceResults);
}

function buildRace(config: RaceConfigRow, raceResults: ResultRow[], electionStatus: ElectionStatus): NormalizedRace {
  const candidates = buildCandidates(raceResults, config.seats, config.race_type, electionStatus);
  const totalVotes = candidates.reduce((sum, candidate) => sum + candidate.votes, 0);

  return {
    election: config.election,
    race: config.race,
    raceType: config.race_type,
    displaySection: config.display_section,
    raceGroup: config.race_group,
    scope: config.scope,
    ward: config.ward,
    seats: config.seats,
    sortOrder: config.sort_order,
    showInKeyRaces: config.show_in_key_races,
    totalVotes,
    candidates,
    wardBreakdown: buildWardBreakdown(raceResults),
  };
}

function buildWardTurnoutBreakdown(turnoutRows: TurnoutRow[]): WardTurnoutBreakdownRow[] {
  const byWard = new Map<string, WardTurnoutBreakdownRow>();

  for (const row of turnoutRows) {
    if (row.election !== 'CITY' || row.ward === 'ALL') {
      continue;
    }

    const existing = byWard.get(row.ward);
    if (existing) {
      existing.ballotsCounted += row.ballots_counted;
      existing.registeredVoters += row.registered_voters;
      continue;
    }

    byWard.set(row.ward, {
      ward: row.ward,
      ballotsCounted: row.ballots_counted,
      registeredVoters: row.registered_voters,
    });
  }

  return Array.from(byWard.values()).sort((a, b) => Number.parseInt(a.ward, 10) - Number.parseInt(b.ward, 10));
}

function citySummaryTurnout(turnoutRows: TurnoutRow[]): {
  ballots: number;
  registered: number;
  turnoutByWard: WardTurnoutBreakdownRow[];
} {
  const cityRows = turnoutRows.filter((row) => row.election === 'CITY');
  const wardRows = cityRows.filter((row) => row.ward !== 'ALL');
  const useRows = wardRows.length > 0 ? wardRows : cityRows;
  const turnoutByWard = buildWardTurnoutBreakdown(turnoutRows);

  const totals = useRows.reduce(
    (acc, row) => {
      acc.ballots += row.ballots_counted;
      acc.registered += row.registered_voters;
      return acc;
    },
    { ballots: 0, registered: 0 },
  );

  return {
    ...totals,
    turnoutByWard,
  };
}

function buildReportingSummary(wardStatuses: WardStatusRow[], turnoutRows: TurnoutRow[]): ReportingSummaryData {
  const uniqueWards = Array.from(new Set(wardStatuses.map((row) => row.ward))).filter((ward) => ward !== 'ALL');
  const totalWards = uniqueWards.length > 0 ? uniqueWards.length : 3;
  const reportedWards = wardStatuses.filter(
    (row) => row.ward !== 'ALL' && (row.status === 'REPORTED' || row.status === 'FINAL'),
  ).length;

  const turnout = citySummaryTurnout(turnoutRows);
  const turnoutPercentage = turnout.registered > 0 ? (turnout.ballots / turnout.registered) * 100 : 0;
  const percentReporting = totalWards > 0 ? (reportedWards / totalWards) * 100 : 0;

  return {
    reportedWards,
    totalWards,
    percentReporting,
    ballotsCounted: turnout.ballots,
    registeredVoters: turnout.registered,
    turnoutByWard: turnout.turnoutByWard,
    turnoutPercentage,
    isFinal: wardStatuses.length > 0 && wardStatuses.every((row) => row.status === 'FINAL'),
  };
}

function buildElectionSection(
  id: ElectionId,
  electionStatus: ElectionStatus,
  configs: RaceConfigRow[],
  groupedResults: Map<string, ResultRow[]>,
): ElectionSectionData {
  const races = configs
    .filter((config) => config.election === id && config.enabled)
    .map((config) => {
      const results = groupedResults.get(raceKey(config.election, config.race)) || [];
      return buildRace(config, results, electionStatus);
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    id,
    title: id === 'CITY' ? appTheme.citySectionTitle : appTheme.schoolSectionTitle,
    status: electionStatus,
    keyRaces: races.filter((race) => race.showInKeyRaces),
    offices: races.filter((race) => race.raceType === 'office' && !race.showInKeyRaces),
    ballots: races.filter((race) => race.raceType === 'ballot'),
    races,
  };
}

export function normalizeDashboardData(args: {
  results: ResultRow[];
  wardStatuses: WardStatusRow[];
  electionStatuses: ElectionStatusRow[];
  turnout: TurnoutRow[];
  raceConfig: RaceConfigRow[];
}): DashboardData {
  const statusByElection = new Map<ElectionId, ElectionStatus>([
    ['CITY', 'PENDING'],
    ['SCHOOL', 'PENDING'],
  ]);

  for (const status of args.electionStatuses) {
    statusByElection.set(status.election, status.status);
  }

  const groupedResults = new Map<string, ResultRow[]>();
  for (const row of args.results) {
    const key = raceKey(row.election, row.race);
    if (!groupedResults.has(key)) {
      groupedResults.set(key, []);
    }

    groupedResults.get(key)?.push(row);
  }

  const citySection = buildElectionSection(
    'CITY',
    statusByElection.get('CITY') || 'PENDING',
    args.raceConfig,
    groupedResults,
  );
  const schoolSection = buildElectionSection(
    'SCHOOL',
    statusByElection.get('SCHOOL') || 'PENDING',
    args.raceConfig,
    groupedResults,
  );

  const sortedWardStatuses = [...args.wardStatuses]
    .filter((row) => row.ward !== 'ALL')
    .sort((a, b) => Number.parseInt(a.ward, 10) - Number.parseInt(b.ward, 10));

  const summary = buildReportingSummary(sortedWardStatuses, args.turnout);
  const overallFinal =
    summary.isFinal &&
    (statusByElection.get('CITY') || 'PENDING') === 'FINAL' &&
    (statusByElection.get('SCHOOL') || 'PENDING') === 'FINAL';

  return {
    sections: {
      CITY: citySection,
      SCHOOL: schoolSection,
    },
    wardStatuses: sortedWardStatuses,
    summary,
    overallFinal,
  };
}

function buildWorkbookRaceConfig(
  wardResults: WorkbookWardResultRow[],
  citywideResults: WorkbookCitywideResultRow[],
): RaceConfigRow[] {
  const configs = new Map<string, RaceConfigRow>();

  for (const row of wardResults) {
    const key = raceKey(row.election, row.race);
    if (configs.has(key)) {
      continue;
    }

    configs.set(key, {
      election: row.election,
      race: row.race,
      race_type: raceTypeFromDisplaySection(row.display_section),
      display_section: row.display_section,
      race_group: null,
      scope: 'WARD',
      ward: row.ward,
      seats: row.seats,
      sort_order: row.display_order,
      show_in_key_races: false,
      enabled: true,
    });
  }

  for (const row of citywideResults) {
    const key = raceKey(row.election, row.race);
    if (configs.has(key)) {
      continue;
    }

    configs.set(key, {
      election: row.election,
      race: row.race,
      race_type: raceTypeFromDisplaySection(row.display_section),
      display_section: row.display_section,
      race_group: null,
      scope: 'CITYWIDE',
      ward: 'ALL',
      seats: row.seats,
      sort_order: row.display_order,
      show_in_key_races: false,
      enabled: true,
    });
  }

  return Array.from(configs.values()).sort((a, b) => a.sort_order - b.sort_order);
}

export function normalizeWorkbookDashboardData(args: {
  wardResults: WorkbookWardResultRow[];
  citywideResults: WorkbookCitywideResultRow[];
  reporting: WorkbookReportingData;
}): DashboardData {
  const results: ResultRow[] = [
    ...args.wardResults.map((row) => ({
      election: row.election,
      race: row.race,
      ward: row.ward,
      candidate: row.candidate,
      votes: row.votes,
      write_in_winner_name: row.write_in_winner_name,
    })),
    ...args.citywideResults.map((row) => ({
      election: row.election,
      race: row.race,
      ward: 'ALL',
      candidate: row.candidate,
      votes: row.votes,
      wardVotes: row.wardVotes,
      write_in_winner_name: row.write_in_winner_name,
    })),
  ];

  return normalizeDashboardData({
    results,
    wardStatuses: args.reporting.wardStatuses,
    electionStatuses: args.reporting.electionStatuses,
    turnout: args.reporting.turnout,
    raceConfig: buildWorkbookRaceConfig(args.wardResults, args.citywideResults),
  });
}
