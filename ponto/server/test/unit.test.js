// Testes unitários: motor de jornada, geolocalização, biometria e criptografia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectedFor, computeDay, nextAllowedTypes } from '../src/lib/journey.js';
import { analyzeGps, haversine } from '../src/lib/geo.js';
import { verifyLiveness, checkDescriptorSet, identify } from '../src/lib/face.js';
import { hashPassword, verifyPassword, totpCode, verifyTotp, generateTotpSecret, encrypt, decrypt } from '../src/lib/crypto.js';
import { localToUtc, zoned } from '../src/lib/time.js';

const TZ = 'America/Sao_Paulo';
const weekly = { type: 'weekly', config: { days: { 1: { start: '08:00', end: '17:00', break_start: '12:00', break_end: '13:00' } } } };
const at = (date, hhmm) => localToUtc(date, Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), TZ).toISOString();
const MON = '2026-12-07';

test('jornada: dia normal sem ocorrências dentro da tolerância', () => {
  const exp = expectedFor(weekly, MON);
  assert.equal(exp.expectedMin, 480);
  const d = computeDay({ date: MON, expected: exp, tz: TZ, tolerance: 10, today: '2026-12-14',
    punches: [{ type: 'entry', punched_at: at(MON, '08:05') }, { type: 'break_out', punched_at: at(MON, '12:00') }, { type: 'break_in', punched_at: at(MON, '13:00') }, { type: 'exit', punched_at: at(MON, '17:03') }] });
  assert.equal(d.worked_min, 478);
  assert.equal(d.late_min, 0);
  assert.equal(d.balance_min, 0);
});

test('jornada: atraso, hora extra e falta', () => {
  const exp = expectedFor(weekly, MON);
  const late = computeDay({ date: MON, expected: exp, tz: TZ, tolerance: 10, today: '2026-12-14',
    punches: [{ type: 'entry', punched_at: at(MON, '08:30') }, { type: 'exit', punched_at: at(MON, '19:30') }] });
  assert.equal(late.late_min, 30);
  assert.equal(late.worked_min, 660);
  assert.equal(late.overtime_min, 180);
  const abs = computeDay({ date: MON, expected: exp, tz: TZ, tolerance: 10, today: '2026-12-14', punches: [] });
  assert.equal(abs.absence, true);
  assert.equal(abs.debit_min, 480);
  const exc = computeDay({ date: MON, expected: exp, tz: TZ, tolerance: 10, today: '2026-12-14', punches: [], excused: true });
  assert.equal(exc.absence, false);
});

test('jornada: turno noturno atravessando a meia-noite', () => {
  const night = { type: 'weekly', config: { days: { 1: { start: '22:00', end: '06:00', break_start: '02:00', break_end: '03:00' } } } };
  const exp = expectedFor(night, MON);
  assert.equal(exp.expectedMin, 420);
  const d = computeDay({ date: MON, expected: exp, tz: TZ, tolerance: 10, today: '2026-12-14',
    punches: [{ type: 'entry', punched_at: at(MON, '22:00') }, { type: 'break_out', punched_at: at('2026-12-08', '02:00') },
      { type: 'break_in', punched_at: at('2026-12-08', '03:00') }, { type: 'exit', punched_at: at('2026-12-08', '06:00') }] });
  assert.equal(d.worked_min, 420);
  assert.equal(d.balance_min, 0);
});

test('jornada: 12x36 alterna dias e feriado remove jornada', () => {
  const s = { type: '12x36', config: { start: '07:00', end: '19:00', break_min: 60, anchor_date: '2026-12-01' } };
  assert.equal(expectedFor(s, '2026-12-01').workday, true);
  assert.equal(expectedFor(s, '2026-12-02').workday, false);
  assert.equal(expectedFor(s, '2026-12-03').expectedMin, 660);
  assert.equal(expectedFor(weekly, MON, new Map([[MON, 'Teste']])).workday, false);
  assert.equal(expectedFor(null, MON).reason, 'Sem escala');
});

test('sequência de marcações', () => {
  assert.deepEqual(nextAllowedTypes([]), ['entry']);
  assert.deepEqual(nextAllowedTypes([{ type: 'entry' }]), ['break_out', 'exit']);
  assert.deepEqual(nextAllowedTypes([{ type: 'entry' }, { type: 'break_out' }]), ['break_in']);
  assert.deepEqual(nextAllowedTypes([{ type: 'entry' }, { type: 'exit' }]), []);
  assert.deepEqual(nextAllowedTypes([{ type: 'entry' }, { type: 'exit' }], { allowMultipleShifts: true }), ['entry']);
});

test('GPS: distância (haversine) e detecção de suspeitas', () => {
  const d = haversine(-23.564421, -46.652492, -23.565321, -46.652492);
  assert.ok(Math.abs(d - 100) < 1, `~100 m (${d})`);
  const now = Date.now();
  const same = Array.from({ length: 3 }, () => ({ lat: -23.5644, lng: -46.6525, accuracy: 1, timestamp: now }));
  const r = analyzeGps({ readings: same, serverNow: now, maxAccuracy: 150, lastFix: null, clientTz: 'Europe/Lisbon', companyTz: TZ });
  assert.equal(r.block, null);
  assert.ok(r.suspicious.some((s) => s.includes('irrealista')));
  assert.ok(r.suspicious.some((s) => s.includes('idênticas')));
  assert.ok(r.suspicious.some((s) => s.includes('poucas casas')));
  assert.ok(r.suspicious.some((s) => s.includes('Fuso')));
  const travel = analyzeGps({ readings: [{ lat: -3.1190, lng: -60.0217, accuracy: 20, timestamp: now }], serverNow: now, maxAccuracy: 150,
    lastFix: { lat: -23.5644, lng: -46.6525, at: now - 10 * 60_000 }, companyTz: TZ });
  assert.ok(travel.suspicious.some((s) => s.includes('Deslocamento impossível')));
  assert.equal(analyzeGps({ readings: [], serverNow: now, maxAccuracy: 150 }).block.code, 'GPS_UNAVAILABLE');
  assert.equal(analyzeGps({ readings: [{ lat: 1.123456, lng: 2.123456, accuracy: 500, timestamp: now }], serverNow: now, maxAccuracy: 150 }).block.code, 'GPS_LOW_ACCURACY');
  assert.equal(analyzeGps({ readings: [{ lat: 1.123456, lng: 2.123456, accuracy: 10, timestamp: now - 10 * 60_000 }], serverNow: now, maxAccuracy: 150 }).block.code, 'GPS_STALE');
});

test('biometria: prova de vida e coerência de descritores', () => {
  const frames = (spec) => spec.map((f, i) => ({ t: i * 150, ear: 0.3, yaw: 0, smile: 0.05, ...f }));
  const ok = verifyLiveness(['blink', 'turn_left'], frames([{}, {}, { ear: 0.12 }, {}, {}, { yaw: 0.3 }, { yaw: 0.1 }, {}, {}, {}]));
  assert.equal(ok.ok, true, ok.reasons.join());
  const photo = verifyLiveness(['blink', 'smile'], frames(Array(12).fill({})));
  assert.equal(photo.ok, false);
  const wrongOrder = verifyLiveness(['smile', 'blink'], frames([{}, { ear: 0.1 }, {}, {}, { smile: 0.9 }, {}, {}, {}, {}]));
  assert.equal(wrongOrder.ok, false);
  const base = Array.from({ length: 128 }, (_, i) => Math.sin(i) * 0.1);
  assert.equal(checkDescriptorSet([base, base, base]).ok, false); // quadros idênticos
  const noisy = [0, 1, 2].map((k) => base.map((x, i) => x + Math.cos(i * k) * 0.005));
  assert.equal(checkDescriptorSet(noisy).ok, true);
  const other = base.map((x) => -x);
  const id = identify(base, [{ employee_id: 'a', descriptor: other }, { employee_id: 'b', descriptor: noisy[1] }]);
  assert.equal(id.best.employee_id, 'b');
});

test('criptografia: senha scrypt, AES-GCM e TOTP', async () => {
  const h = await hashPassword('Senha@123');
  assert.ok(await verifyPassword('Senha@123', h));
  assert.equal(await verifyPassword('errada', h), false);
  const key = Buffer.alloc(32, 7);
  assert.equal(decrypt(encrypt('dado sensível', key), key).toString(), 'dado sensível');
  const tampered = encrypt('x', key); tampered[tampered.length - 1] ^= 1;
  assert.throws(() => decrypt(tampered, key));
  const s = generateTotpSecret();
  assert.ok(verifyTotp(s, totpCode(s)));
  assert.equal(verifyTotp(s, '000000') && totpCode(s) !== '000000', false);
  // RFC 6238 vetor de teste (SHA1, T=59s) => 94287082 (8 dígitos) => 287082 (6 dígitos)
  assert.equal(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000), '287082');
});

test('fuso horário: conversão local <-> UTC', () => {
  const d = localToUtc('2026-12-14', 8 * 60, TZ);
  assert.equal(d.toISOString(), '2026-12-14T11:00:00.000Z');
  assert.equal(zoned(d, TZ).time, '08:00');
});
