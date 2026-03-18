import { CsvEndpoints } from './types';

const DEFAULT_ALLOWED_CSV_HOSTS = ['docs.google.com', 'googleusercontent.com'];

const DEFAULT_LEGACY_ENDPOINTS = {
  resultsUrl: '/mock/results.csv',
  wardStatusUrl: '/mock/ward_status.csv',
  electionStatusUrl: '/mock/election_status.csv',
  turnoutUrl: '/mock/turnout.csv',
  raceConfigUrl: '/mock/race_config.csv',
} as const;

const DEFAULT_WORKBOOK_ENDPOINTS = {
  wardResultsUrl: '/mock/ward_results.csv',
  citywideResultsUrl: '/mock/citywide_results.csv',
  reportingUrl: '/mock/reporting.csv',
} as const;

interface EndpointValidationOptions {
  allowAnyHost: boolean;
  allowedHosts: string[];
}

type EnvSource = Record<string, string | undefined>;

interface ResolveEndpointFallbacks {
  legacy?: Partial<typeof DEFAULT_LEGACY_ENDPOINTS>;
  workbook?: Partial<typeof DEFAULT_WORKBOOK_ENDPOINTS>;
}

export function parseAllowedCsvHosts(rawValue?: string): string[] {
  const parsed = (rawValue || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return parsed.length > 0 ? parsed : DEFAULT_ALLOWED_CSV_HOSTS;
}

function isRelativePath(url: string): boolean {
  return url.startsWith('/');
}

function isSameHostOrSubdomain(hostname: string, expectedHost: string): boolean {
  const normalizedHost = hostname.toLowerCase();
  const normalizedExpectedHost = expectedHost.toLowerCase();
  return normalizedHost === normalizedExpectedHost || normalizedHost.endsWith(`.${normalizedExpectedHost}`);
}

function isAllowedHost(hostname: string, allowedHosts: string[]): boolean {
  return allowedHosts.some((allowedHost) => isSameHostOrSubdomain(hostname, allowedHost));
}

export function validateCsvEndpoint(
  rawUrl: string,
  endpointName: string,
  options: EndpointValidationOptions,
): string {
  const url = rawUrl.trim();
  if (!url) {
    throw new Error(`Missing URL for ${endpointName}.`);
  }

  if (isRelativePath(url)) {
    return url;
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`Invalid URL format for ${endpointName}: ${url}`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`Only HTTPS endpoints are allowed for ${endpointName}: ${url}`);
  }

  if (!options.allowAnyHost && !isAllowedHost(parsed.hostname, options.allowedHosts)) {
    throw new Error(
      `Host ${parsed.hostname} is not allowed for ${endpointName}. Allowed hosts: ${options.allowedHosts.join(', ')}`,
    );
  }

  if (isSameHostOrSubdomain(parsed.hostname, 'google.com')) {
    const outputFormat = parsed.searchParams.get('output');
    if (outputFormat && outputFormat.toLowerCase() !== 'csv') {
      throw new Error(`Google Sheets endpoint must use output=csv for ${endpointName}.`);
    }
  }

  return parsed.toString();
}

function envFlag(value: string | undefined): boolean {
  return (value || '').trim().toLowerCase() === 'true';
}

function valueOrFallback(value: string | undefined, fallback?: string): string | undefined {
  const trimmed = value?.trim();
  if (trimmed) {
    return trimmed;
  }

  return fallback;
}

function hasConfiguredValue(value: string | undefined): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasAnyWorkbookEnv(env: EnvSource): boolean {
  return [env.VITE_WARD_RESULTS_CSV_URL, env.VITE_CITYWIDE_RESULTS_CSV_URL, env.VITE_REPORTING_CSV_URL].some(
    hasConfiguredValue,
  );
}

function hasAllWorkbookEnv(env: EnvSource): boolean {
  return [env.VITE_WARD_RESULTS_CSV_URL, env.VITE_CITYWIDE_RESULTS_CSV_URL, env.VITE_REPORTING_CSV_URL].every(
    hasConfiguredValue,
  );
}

function hasAnyLegacyEnv(env: EnvSource): boolean {
  return [
    env.VITE_RESULTS_CSV_URL,
    env.VITE_WARD_STATUS_CSV_URL,
    env.VITE_ELECTION_STATUS_CSV_URL,
    env.VITE_TURNOUT_CSV_URL,
    env.VITE_RACE_CONFIG_CSV_URL,
  ].some(hasConfiguredValue);
}

function resolveWorkbookEndpoints(
  env: EnvSource,
  options: EndpointValidationOptions,
  fallbacks?: Partial<typeof DEFAULT_WORKBOOK_ENDPOINTS>,
): CsvEndpoints | null {
  const wardResultsUrl = valueOrFallback(env.VITE_WARD_RESULTS_CSV_URL, fallbacks?.wardResultsUrl);
  const citywideResultsUrl = valueOrFallback(env.VITE_CITYWIDE_RESULTS_CSV_URL, fallbacks?.citywideResultsUrl);
  const reportingUrl = valueOrFallback(env.VITE_REPORTING_CSV_URL, fallbacks?.reportingUrl);

  if (!wardResultsUrl || !citywideResultsUrl || !reportingUrl) {
    return null;
  }

  return {
    mode: 'workbook',
    wardResultsUrl: validateCsvEndpoint(wardResultsUrl, 'VITE_WARD_RESULTS_CSV_URL', options),
    citywideResultsUrl: validateCsvEndpoint(citywideResultsUrl, 'VITE_CITYWIDE_RESULTS_CSV_URL', options),
    reportingUrl: validateCsvEndpoint(reportingUrl, 'VITE_REPORTING_CSV_URL', options),
  };
}

export function resolveCsvEndpoints(
  env: EnvSource,
  options: EndpointValidationOptions,
  fallbacks: ResolveEndpointFallbacks = {},
): CsvEndpoints {
  const workbookEndpoints = resolveWorkbookEndpoints(env, options, fallbacks.workbook);
  if (workbookEndpoints) {
    return workbookEndpoints;
  }

  return {
    mode: 'legacy',
    resultsUrl: validateCsvEndpoint(
      valueOrFallback(env.VITE_RESULTS_CSV_URL, fallbacks.legacy?.resultsUrl) || '',
      'VITE_RESULTS_CSV_URL',
      options,
    ),
    wardStatusUrl: validateCsvEndpoint(
      valueOrFallback(env.VITE_WARD_STATUS_CSV_URL, fallbacks.legacy?.wardStatusUrl) || '',
      'VITE_WARD_STATUS_CSV_URL',
      options,
    ),
    electionStatusUrl: validateCsvEndpoint(
      valueOrFallback(env.VITE_ELECTION_STATUS_CSV_URL, fallbacks.legacy?.electionStatusUrl) || '',
      'VITE_ELECTION_STATUS_CSV_URL',
      options,
    ),
    turnoutUrl: validateCsvEndpoint(
      valueOrFallback(env.VITE_TURNOUT_CSV_URL, fallbacks.legacy?.turnoutUrl) || '',
      'VITE_TURNOUT_CSV_URL',
      options,
    ),
    raceConfigUrl: validateCsvEndpoint(
      valueOrFallback(env.VITE_RACE_CONFIG_CSV_URL, fallbacks.legacy?.raceConfigUrl) || '',
      'VITE_RACE_CONFIG_CSV_URL',
      options,
    ),
  };
}

const allowedCsvHosts = parseAllowedCsvHosts(import.meta.env.VITE_ALLOWED_CSV_HOSTS);
const allowAnyCsvHost = envFlag(import.meta.env.VITE_ALLOW_ANY_CSV_HOST);

const validationOptions: EndpointValidationOptions = {
  allowAnyHost: allowAnyCsvHost,
  allowedHosts: allowedCsvHosts,
};

const runtimeEnv = import.meta.env as EnvSource;

export const csvEndpoints: CsvEndpoints = hasAllWorkbookEnv(runtimeEnv) || hasAnyLegacyEnv(runtimeEnv) || hasAnyWorkbookEnv(runtimeEnv)
  ? resolveCsvEndpoints(runtimeEnv, validationOptions)
  : resolveCsvEndpoints(runtimeEnv, validationOptions, {
      legacy: DEFAULT_LEGACY_ENDPOINTS,
      workbook: DEFAULT_WORKBOOK_ENDPOINTS,
    });

export const refreshIntervalMs = 20_000;

