import assert from 'node:assert/strict';
import { HttpsError } from 'firebase-functions/v2/https';
import { toPublicCatalogueHttpsError } from '../src/callables/catalogueCallables';
import { toQuotationHttpsError } from '../src/callables/quotationCallables';
import {
  QuotationConfigurationError,
  QuotationSubmissionError,
} from '../src/services/quotationRateLimiter';

const FORBIDDEN_SNIPPETS = [
  '8xgIbnRgUGTZMW4rYJ1i88joKOr1',
  'owner@example.com',
  '203.0.113.42',
  '+91 98765-43210',
  'projects/priyafurniture-uat/databases/(default)/documents/quotationRequests/q_123',
  'super-secret-salt-value-xyz',
];

function assertNoSensitiveLeak(payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  assert.equal('message' in payload, false);
  assert.equal('errorMessage' in payload, false);
  assert.equal('stack' in payload, false);
  for (const snippet of FORBIDDEN_SNIPPETS) {
    assert.equal(
      serialized.includes(snippet),
      false,
      `Expected diagnostic payload not to contain sensitive snippet: ${snippet}`
    );
  }
}

function makeLoggedCollector(): {
  events: Array<{ eventName: string; payload: Record<string, unknown> }>;
  logError: (eventName: string, payload: Record<string, unknown>) => void;
} {
  const events: Array<{ eventName: string; payload: Record<string, unknown> }> = [];
  return {
    events,
    logError(eventName, payload) {
      events.push({ eventName, payload });
    },
  };
}

function runTests(): void {
  // 1. submitQuotationRequest outer unexpected error logs strict allowlist only
  {
    const collector = makeLoggedCollector();
    const rawError = Object.assign(
      new Error(
        'Failed for 8xgIbnRgUGTZMW4rYJ1i88joKOr1 owner@example.com 203.0.113.42 +91 98765-43210 projects/priyafurniture-uat/databases/(default)/documents/quotationRequests/q_123 super-secret-salt-value-xyz'
      ),
      { name: 'CustomUid8xgIbnRgUGTZMW4rYJ1i88joKOr1Error', code: 7 }
    );

    const result = toQuotationHttpsError(rawError, collector.logError);
    assert.ok(result instanceof HttpsError);
    assert.equal(result.code, 'internal');
    assert.equal(
      result.message,
      'Unable to persist the quotation request right now. Please try again shortly.'
    );
    assert.equal(collector.events.length, 1);
    assert.equal(collector.events[0].eventName, 'quotation_submission_callable_error');
    assert.deepEqual(collector.events[0].payload, {
      source: 'submit_quotation_callable',
      errorName: 'Error',
      errorCode: 7,
      errorLabel: 'PERMISSION_DENIED',
    });
    assertNoSensitiveLeak(collector.events[0].payload);
  }

  // 2. QuotationConfigurationError logs allowlisted metadata without raw message
  {
    const collector = makeLoggedCollector();
    const configErr = new QuotationConfigurationError(
      'Invalid config for super-secret-salt-value-xyz 203.0.113.42'
    );
    const result = toQuotationHttpsError(configErr, collector.logError);
    assert.equal(result.code, 'internal');
    assert.equal(
      result.message,
      'Quotation submission is temporarily unavailable. Please try again shortly.'
    );
    assert.equal(collector.events.length, 1);
    assert.equal(collector.events[0].eventName, 'quotation_rate_limit_configuration_error');
    assert.deepEqual(collector.events[0].payload, {
      source: 'quotation_runtime_config',
      errorName: 'Error',
      errorLabel: 'UNKNOWN',
    });
    assertNoSensitiveLeak(collector.events[0].payload);
  }

  // 3. QuotationSubmissionError('INTERNAL') does not double-log at outer boundary
  {
    const collector = makeLoggedCollector();
    const storeErr = new QuotationSubmissionError(
      'INTERNAL',
      'Unable to persist the quotation request right now. Please try again shortly.'
    );
    const result = toQuotationHttpsError(storeErr, collector.logError);
    assert.equal(result.code, 'internal');
    assert.equal(
      result.message,
      'Unable to persist the quotation request right now. Please try again shortly.'
    );
    assert.equal(collector.events.length, 0);
  }

  // 4. Existing HttpsError passes through without logging
  {
    const collector = makeLoggedCollector();
    const original = new HttpsError('unauthenticated', 'Sign in required.');
    const result = toQuotationHttpsError(original, collector.logError);
    assert.equal(result, original);
    assert.equal(collector.events.length, 0);
  }

  // 5. Non-Error throwable in quotation callable logs safe fallback
  {
    const collector = makeLoggedCollector();
    const result = toQuotationHttpsError(
      'owner@example.com super-secret-salt-value-xyz +91 98765-43210',
      collector.logError
    );
    assert.equal(result.code, 'internal');
    assert.equal(collector.events.length, 1);
    assert.equal(collector.events[0].eventName, 'quotation_submission_callable_error');
    assert.deepEqual(collector.events[0].payload, {
      source: 'submit_quotation_callable',
      errorName: 'NonError',
      errorLabel: 'UNKNOWN',
    });
    assertNoSensitiveLeak(collector.events[0].payload);
  }

  // 6. listPublicCatalogueOverrides error logs allowlisted metadata only
  {
    const collector = makeLoggedCollector();
    const firestoreErr = Object.assign(
      new Error(
        'PERMISSION_DENIED on projects/priyafurniture-uat/databases/(default)/documents/quotationRequests/q_123 for owner@example.com 8xgIbnRgUGTZMW4rYJ1i88joKOr1'
      ),
      { name: 'FirestoreError', code: 'permission-denied' }
    );
    const result = toPublicCatalogueHttpsError(firestoreErr, collector.logError);
    assert.ok(result instanceof HttpsError);
    assert.equal(result.code, 'internal');
    assert.equal(result.message, 'Unable to load live catalogue updates right now.');
    assert.equal(collector.events.length, 1);
    assert.equal(collector.events[0].eventName, 'public_catalogue_callable_error');
    assert.deepEqual(collector.events[0].payload, {
      source: 'list_public_catalogue_overrides',
      errorName: 'FirestoreError',
      errorCode: 'PERMISSION_DENIED',
      errorLabel: 'PERMISSION_DENIED',
    });
    assertNoSensitiveLeak(collector.events[0].payload);
  }

  // 7. listPublicCatalogueOverrides non-Error throwable and HttpsError passthrough
  {
    const collector = makeLoggedCollector();
    const nonErrorResult = toPublicCatalogueHttpsError(
      { code: 'unauthenticated-extra', raw: '203.0.113.42' },
      collector.logError
    );
    assert.equal(nonErrorResult.code, 'internal');
    assert.equal(collector.events.length, 1);
    assert.deepEqual(collector.events[0].payload, {
      source: 'list_public_catalogue_overrides',
      errorName: 'NonError',
      errorLabel: 'UNKNOWN',
    });
    assertNoSensitiveLeak(collector.events[0].payload);

    const passthroughCollector = makeLoggedCollector();
    const original = new HttpsError('unavailable', 'Try again.');
    assert.equal(toPublicCatalogueHttpsError(original, passthroughCollector.logError), original);
    assert.equal(passthroughCollector.events.length, 0);
  }

  console.log('callableErrorDiagnostics.test.ts: ALL 7 TEST GROUPS PASSED');
}

runTests();
