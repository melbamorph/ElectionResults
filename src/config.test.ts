import { describe, expect, it } from 'vitest';
import { parseAllowedCsvHosts, resolveCsvEndpoints, validateCsvEndpoint } from './config';

describe('config security validation', () => {
  const strictOptions = {
    allowAnyHost: false,
    allowedHosts: ['docs.google.com'],
  };
  const allowAnyHostOptions = {
    allowAnyHost: true,
    allowedHosts: [],
  };

  it('accepts relative mock endpoints', () => {
    expect(validateCsvEndpoint('/mock/results.csv', 'results', strictOptions)).toBe('/mock/results.csv');
  });

  it('accepts allowed https hosts', () => {
    const url = 'https://docs.google.com/spreadsheets/d/e/example/pubhtml?output=csv';
    expect(validateCsvEndpoint(url, 'results', strictOptions)).toContain('docs.google.com');
  });

  it('rejects non-https urls', () => {
    expect(() =>
      validateCsvEndpoint('http://docs.google.com/spreadsheets/d/e/example/pubhtml?output=csv', 'results', strictOptions),
    ).toThrow(/https/i);
  });

  it('rejects hosts outside allowlist', () => {
    expect(() =>
      validateCsvEndpoint('https://evil.example.com/results.csv', 'results', strictOptions),
    ).toThrow(/not allowed/i);
  });

  it('does not treat deceptive google-like domains as google hosts', () => {
    expect(
      validateCsvEndpoint(
        'https://evilgoogle.com/results.csv?output=html',
        'results',
        allowAnyHostOptions,
      ),
    ).toContain('evilgoogle.com');
  });

  it('rejects non-csv output for google hosts', () => {
    expect(() =>
      validateCsvEndpoint(
        'https://docs.google.com/spreadsheets/d/e/example/pubhtml?output=html',
        'results',
        allowAnyHostOptions,
      ),
    ).toThrow(/output=csv/i);
  });

  it('parses custom allowed host list', () => {
    expect(parseAllowedCsvHosts('example.com, data.example.org')).toEqual(['example.com', 'data.example.org']);
  });

  it('prefers workbook endpoints when all workbook urls are present', () => {
    const endpoints = resolveCsvEndpoints(
      {
        VITE_WARD_RESULTS_CSV_URL: '/mock/ward_results.csv',
        VITE_CITYWIDE_RESULTS_CSV_URL: '/mock/citywide_results.csv',
        VITE_REPORTING_CSV_URL: '/mock/reporting.csv',
        VITE_RESULTS_CSV_URL: '/mock/results.csv',
        VITE_WARD_STATUS_CSV_URL: '/mock/ward_status.csv',
        VITE_ELECTION_STATUS_CSV_URL: '/mock/election_status.csv',
        VITE_TURNOUT_CSV_URL: '/mock/turnout.csv',
        VITE_RACE_CONFIG_CSV_URL: '/mock/race_config.csv',
      },
      strictOptions,
    );

    expect(endpoints).toEqual({
      mode: 'workbook',
      wardResultsUrl: '/mock/ward_results.csv',
      citywideResultsUrl: '/mock/citywide_results.csv',
      reportingUrl: '/mock/reporting.csv',
    });
  });

  it('falls back to legacy endpoints when workbook urls are incomplete', () => {
    const endpoints = resolveCsvEndpoints(
      {
        VITE_WARD_RESULTS_CSV_URL: '/mock/ward_results.csv',
        VITE_RESULTS_CSV_URL: '/mock/results.csv',
        VITE_WARD_STATUS_CSV_URL: '/mock/ward_status.csv',
        VITE_ELECTION_STATUS_CSV_URL: '/mock/election_status.csv',
        VITE_TURNOUT_CSV_URL: '/mock/turnout.csv',
        VITE_RACE_CONFIG_CSV_URL: '/mock/race_config.csv',
      },
      strictOptions,
    );

    expect(endpoints).toEqual({
      mode: 'legacy',
      resultsUrl: '/mock/results.csv',
      wardStatusUrl: '/mock/ward_status.csv',
      electionStatusUrl: '/mock/election_status.csv',
      turnoutUrl: '/mock/turnout.csv',
      raceConfigUrl: '/mock/race_config.csv',
    });
  });
});
