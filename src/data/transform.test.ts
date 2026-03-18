import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normalizeDashboardData,
  normalizeWorkbookDashboardData,
  parseCitywideResultsCsv,
  parseElectionStatusCsv,
  parseRaceConfigCsv,
  parseReportingCsv,
  parseResultsCsv,
  parseTurnoutCsv,
  parseWardResultsCsv,
  parseWardStatusCsv,
} from './transform';

const resultsCsv = `election,race,ward,candidate,votes,ward_1,ward_2,ward_3
CITY,City Councilor At Large,ALL,Padme N. Amidala,340,110,120,110
CITY,City Councilor At Large,ALL,Yoda M. Jedi,325,105,110,110
CITY,City Councilor At Large,ALL,Chewbacca R. Wookiee,280,90,95,95
CITY,Ward Councilor Ward 1,1,Luke T. Skywalker,120,,,
CITY,Ward Councilor Ward 1,1,Leia M. Organa,95,,,
CITY,Ward Councilor Ward 2,2,Han R. Solo,98,,,
CITY,Ward Councilor Ward 2,2,Obi-Wan J. Kenobi,110,,,
SCHOOL,School Board,ALL,R2-D2 A. Astromech,410,140,135,135
SCHOOL,School Board,ALL,Boba F. Fett,398,132,133,133
SCHOOL,School Board,ALL,Grogu B. Child,372,120,126,126
`;

const wardStatusCsv = `ward,status
1,FINAL
2,REPORTED
3,PENDING
`;

const electionStatusCsv = `election,status
CITY,REPORTED
SCHOOL,PENDING
`;

const turnoutCsv = `election,ward,ballots_counted,registered_voters
CITY,1,745,2700
CITY,2,690,2600
CITY,3,699,3120
CITY,ALL,2134,8420
SCHOOL,ALL,2200,8600
`;

const raceConfigCsv = `election,race,race_type,race_group,scope,ward,seats,sort_order,show_in_key_races,enabled
CITY,City Councilor At Large,office,Citywide Ballot,CITYWIDE,ALL,2,1,TRUE,TRUE
CITY,Ward Councilor Ward 1,office,Ward Ballot A,WARD,1,1,2,TRUE,TRUE
CITY,Ward Councilor Ward 2,office,Ward Ballot B,WARD,2,1,3,FALSE,TRUE
SCHOOL,School Board,office,,CITYWIDE,ALL,3,1,TRUE,TRUE
`;

function readMockFile(name: string): string {
  return readFileSync(path.join(process.cwd(), 'public', 'mock', name), 'utf8');
}

function toComparableDashboard(data: ReturnType<typeof normalizeDashboardData>) {
  return {
    overallFinal: data.overallFinal,
    wardStatuses: data.wardStatuses,
    summary: data.summary,
    sections: Object.fromEntries(
      Object.entries(data.sections).map(([id, section]) => [
        id,
        {
          id: section.id,
          title: section.title,
          status: section.status,
          races: section.races.map((race) => ({
            election: race.election,
            race: race.race,
            raceType: race.raceType,
            displaySection: race.displaySection,
            scope: race.scope,
            ward: race.ward,
            seats: race.seats,
            sortOrder: race.sortOrder,
            totalVotes: race.totalVotes,
            candidates: race.candidates,
            wardBreakdown: race.wardBreakdown,
          })),
        },
      ]),
    ),
  };
}

describe('CSV parsing and normalization', () => {
  it('throws on missing required headers', () => {
    const invalid = `election,race,ward,candidate\nCITY,Race,ALL,Name`;
    expect(() => parseResultsCsv(invalid)).toThrow(/missing required headers/i);
  });

  it('accepts CSV with preamble rows before the header', () => {
    const withPreamble = `Generated at,2026-01-01
Notes,Unofficial
election,race,ward,candidate,votes
CITY,Race,ALL,Name,10`;
    const parsed = parseResultsCsv(withPreamble);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ election: 'CITY', race: 'Race', ward: 'ALL', candidate: 'Name', votes: 10 });
  });

  it('computes winners, turnout, ward reporting metrics, race groups, and write-ins default rows', () => {
    const data = normalizeDashboardData({
      results: parseResultsCsv(resultsCsv),
      wardStatuses: parseWardStatusCsv(wardStatusCsv),
      electionStatuses: parseElectionStatusCsv(electionStatusCsv),
      turnout: parseTurnoutCsv(turnoutCsv),
      raceConfig: parseRaceConfigCsv(raceConfigCsv),
    });

    expect(data.summary.ballotsCounted).toBe(2134);
    expect(data.summary.registeredVoters).toBe(8420);
    expect(data.summary.reportedWards).toBe(2);
    expect(data.summary.totalWards).toBe(3);
    expect(data.summary.turnoutByWard).toEqual([
      { ward: '1', ballotsCounted: 745, registeredVoters: 2700 },
      { ward: '2', ballotsCounted: 690, registeredVoters: 2600 },
      { ward: '3', ballotsCounted: 699, registeredVoters: 3120 },
    ]);

    const atLarge = data.sections.CITY.races.find((race) => race.race === 'City Councilor At Large');
    expect(atLarge).toBeDefined();
    expect(atLarge?.raceGroup).toBe('Citywide Ballot');
    expect(atLarge?.displaySection).toBe('POSITIONS');
    expect(atLarge?.candidates.filter((candidate) => candidate.isWinner).map((candidate) => candidate.candidate)).toEqual([
      'Padme N. Amidala',
      'Yoda M. Jedi',
    ]);
    expect(atLarge?.candidates.find((candidate) => candidate.candidate === 'Write-Ins')).toMatchObject({
      votes: 0,
      isWinner: false,
    });
    expect(atLarge?.wardBreakdown.map((row) => row.ward)).toEqual(['1', '2', '3']);
    expect(atLarge?.wardBreakdown.find((row) => row.ward === '2')?.totalVotes).toBe(325);
    expect(
      atLarge?.wardBreakdown
        .find((row) => row.ward === '2')
        ?.candidates.find((candidate) => candidate.candidate === 'Padme N. Amidala')
        ?.votes,
    ).toBe(120);

    const schoolBoard = data.sections.SCHOOL.races.find((race) => race.race === 'School Board');
    expect(schoolBoard?.raceGroup).toBeNull();
    expect(schoolBoard?.candidates.every((candidate) => !candidate.isWinner)).toBe(true);
    expect(schoolBoard?.candidates.find((candidate) => candidate.candidate === 'Write-Ins')).toMatchObject({
      votes: 0,
      isWinner: false,
    });
    expect(schoolBoard?.wardBreakdown.map((row) => row.ward)).toEqual(['1', '2', '3']);
    expect(schoolBoard?.wardBreakdown.find((row) => row.ward === '1')?.totalVotes).toBe(392);

    const wardRace = data.sections.CITY.races.find((race) => race.race === 'Ward Councilor Ward 1');
    expect(wardRace?.raceGroup).toBe('Ward Ballot A');
    expect(wardRace?.wardBreakdown.length).toBe(1);

    expect(data.overallFinal).toBe(false);
  });

  it('shows write-in winner names only when a write-in candidate wins an office race', () => {
    const writeInResultsCsv = `election,race,ward,candidate,votes,write_in_winner_name
CITY,Town Clerk,ALL,Write In,125,Din Djarin
CITY,Town Clerk,ALL,Mace W. Windu,100,
CITY,Budget Question,ALL,Yes,210,
CITY,Budget Question,ALL,No,180,
CITY,Budget Question,ALL,Write-Ins,3,
`;

    const writeInRaceConfigCsv = `election,race,race_type,race_group,scope,ward,seats,sort_order,show_in_key_races,enabled
CITY,Town Clerk,office,,CITYWIDE,ALL,1,1,TRUE,TRUE
CITY,Budget Question,ballot,,CITYWIDE,ALL,1,2,FALSE,TRUE
`;

    const data = normalizeDashboardData({
      results: parseResultsCsv(writeInResultsCsv),
      wardStatuses: parseWardStatusCsv(wardStatusCsv),
      electionStatuses: parseElectionStatusCsv('election,status\nCITY,FINAL\nSCHOOL,PENDING\n'),
      turnout: parseTurnoutCsv(turnoutCsv),
      raceConfig: parseRaceConfigCsv(writeInRaceConfigCsv),
    });

    const townClerk = data.sections.CITY.races.find((race) => race.race === 'Town Clerk');
    expect(townClerk?.candidates[0]).toMatchObject({ candidate: 'Write-Ins (Din Djarin)', votes: 125, isWinner: true });

    const budgetQuestion = data.sections.CITY.races.find((race) => race.race === 'Budget Question');
    expect(budgetQuestion?.candidates[0]).toMatchObject({ candidate: 'Yes', votes: 210, isLeader: true, isWinner: true });
    expect(budgetQuestion?.candidates[1]).toMatchObject({ candidate: 'No', votes: 180, isWinner: false });
    expect(budgetQuestion?.candidates.find((candidate) => candidate.candidate === 'Write-Ins')).toMatchObject({ votes: 3 });
    expect(budgetQuestion?.candidates.some((candidate) => candidate.candidate.includes('(Din Djarin)'))).toBe(false);
  });

  it('keeps race entries sorted by descending votes while ballots are still counting', () => {
    const countingResultsCsv = `election,race,ward,candidate,votes
CITY,Budget Question,ALL,Write-Ins,3
CITY,Budget Question,ALL,No,180
CITY,Budget Question,ALL,Yes,210
`;

    const countingRaceConfigCsv = `election,race,race_type,race_group,scope,ward,seats,sort_order,show_in_key_races,enabled
CITY,Budget Question,ballot,,CITYWIDE,ALL,1,1,FALSE,TRUE
`;

    const data = normalizeDashboardData({
      results: parseResultsCsv(countingResultsCsv),
      wardStatuses: parseWardStatusCsv(wardStatusCsv),
      electionStatuses: parseElectionStatusCsv('election,status\nCITY,COUNTING\nSCHOOL,PENDING\n'),
      turnout: parseTurnoutCsv(turnoutCsv),
      raceConfig: parseRaceConfigCsv(countingRaceConfigCsv),
    });

    const budgetQuestion = data.sections.CITY.races.find((race) => race.race === 'Budget Question');
    expect(budgetQuestion?.candidates.map((candidate) => candidate.candidate)).toEqual(['Yes', 'No', 'Write-Ins']);
    expect(budgetQuestion?.candidates[0]).toMatchObject({ votes: 210, isLeader: true, isWinner: false });
  });

  it('parses workbook reporting rows into election status, ward status, and turnout data', () => {
    const reportingCsv = `kind,election,ward,status,ballots_counted,registered_voters
ELECTION_STATUS,CITY,,COUNTING,,
ELECTION_STATUS,SCHOOL,,REPORTED,,
WARD_REPORTING,CITY,1,REPORTED,745,2700
WARD_REPORTING,CITY,2,COUNTING,690,2600
`;

    expect(parseReportingCsv(reportingCsv)).toEqual({
      electionStatuses: [
        { election: 'CITY', status: 'COUNTING' },
        { election: 'SCHOOL', status: 'REPORTED' },
      ],
      wardStatuses: [
        { ward: '1', status: 'REPORTED' },
        { ward: '2', status: 'COUNTING' },
      ],
      turnout: [
        { election: 'CITY', ward: '1', ballots_counted: 745, registered_voters: 2700 },
        { election: 'CITY', ward: '2', ballots_counted: 690, registered_voters: 2600 },
      ],
    });
  });

  it('falls back to ward column totals when workbook citywide totals are blank or zeroed', () => {
    const parsed = parseCitywideResultsCsv(`election,display_section,race,seats,display_order,candidate,votes,ward_1,ward_2,ward_3
CITY,POSITIONS,City Councilor At Large,2,1,Padme N. Amidala,,110,120,110
CITY,POSITIONS,City Councilor At Large,2,1,Yoda M. Jedi,0,105,110,110
`);

    expect(parsed.map((row) => row.votes)).toEqual([340, 325]);
  });

  it('normalizes workbook mock data to the same dashboard results as the legacy mock data', () => {
    const legacy = normalizeDashboardData({
      results: parseResultsCsv(readMockFile('results.csv')),
      wardStatuses: parseWardStatusCsv(readMockFile('ward_status.csv')),
      electionStatuses: parseElectionStatusCsv(readMockFile('election_status.csv')),
      turnout: parseTurnoutCsv(readMockFile('turnout.csv')),
      raceConfig: parseRaceConfigCsv(readMockFile('race_config.csv')),
    });

    const workbook = normalizeWorkbookDashboardData({
      wardResults: parseWardResultsCsv(readMockFile('ward_results.csv')),
      citywideResults: parseCitywideResultsCsv(readMockFile('citywide_results.csv')),
      reporting: parseReportingCsv(readMockFile('reporting.csv')),
    });

    expect(toComparableDashboard(workbook)).toEqual(toComparableDashboard(legacy));
  });
});
