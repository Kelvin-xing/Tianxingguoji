import test from 'node:test';
import assert from 'node:assert/strict';
import { guardianConfirmationDefault, guardianConfirmationTimeError } from '../../../components/cases/guardian-confirmation-time.ts';
test('same-minute confirmation preserves approval milliseconds',()=>{
 const approval='2026-11-28T01:20:35.456Z', now=Date.parse('2026-11-28T01:20:40.123Z');
 const value=guardianConfirmationDefault(approval,now);
 assert.equal(Date.parse(value),now);
 assert.equal(guardianConfirmationTimeError(value,approval,now),null);
 assert.match(guardianConfirmationTimeError('2026-11-28T01:20:00Z',approval,now)!,/timeEarly/);
});
test('default does not precede approval even with a slow client clock',()=>{
 const approval='2026-11-28T01:20:35.456Z';
 assert.equal(Date.parse(guardianConfirmationDefault(approval,Date.parse(approval)-100)),Date.parse(approval));
 assert.match(guardianConfirmationTimeError('invalid',approval)!,/timeInvalid/);
 assert.match(guardianConfirmationTimeError('2026-11-28T02:00:00Z',approval,Date.parse(approval))!,/timeFuture/);
});
