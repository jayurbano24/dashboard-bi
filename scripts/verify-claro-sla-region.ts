import {
  formatClaroSlaTargetLabel,
  getClaroSlaBusinessDays,
  getClaroSlaTargetDays,
  resolveGamNoGamFromCanal,
} from '../src/lib/claro-sla';

const samples = [
  { canal: 'G201-Central', expectedRegion: 'GAM', expectedTarget: 4 },
  { canal: 'G217-Reformita', expectedRegion: 'GAM', expectedTarget: 4 },
  { canal: 'G241-Quetzaltenango', expectedRegion: 'NO GAM', expectedTarget: 2 },
  { canal: 'G252-Escuintla', expectedRegion: 'NO GAM', expectedTarget: 2 },
  { canal: 'G275-Cobán', expectedRegion: 'NO GAM', expectedTarget: 2 },
];

console.log('=== Clasificación GAM / NO GAM ===');
for (const sample of samples) {
  const region = resolveGamNoGamFromCanal(sample.canal);
  const target = getClaroSlaTargetDays(region);
  const ok = region === sample.expectedRegion && target === sample.expectedTarget;
  console.log(
    `${ok ? 'OK' : 'FAIL'} ${sample.canal} → ${region} · objetivo ${target} · ${formatClaroSlaTargetLabel(region)}`,
  );
}

console.log('\n=== SLA binario (ejemplos) ===');
const ingreso = new Date('2026-09-01T10:00:00-06:00');

const gamCases = [
  { label: 'GAM dentro SLA (3 días hábiles)', end: '2026-09-04T16:00:00-06:00', expect: 'En SLA' },
  { label: 'GAM fuera SLA (5 días hábiles)', end: '2026-09-08T16:00:00-06:00', expect: 'Fuera de SLA' },
];

const noGamCases = [
  { label: 'NO GAM dentro SLA (2 días hábiles)', end: '2026-09-03T16:00:00-06:00', expect: 'En SLA' },
  { label: 'NO GAM fuera SLA (3 días hábiles)', end: '2026-09-04T16:00:00-06:00', expect: 'Fuera de SLA' },
];

const classify = (canal: string, endIso: string) => {
  const region = resolveGamNoGamFromCanal(canal);
  const target = getClaroSlaTargetDays(region);
  const end = new Date(endIso);
  const aging = getClaroSlaBusinessDays(ingreso, end);
  const status = aging <= target ? 'En SLA' : 'Fuera de SLA';
  return { region, target, aging, status };
};

for (const sample of gamCases) {
  const result = classify('G201-Central', sample.end);
  const ok = result.status === sample.expect;
  console.log(
    `${ok ? 'OK' : 'FAIL'} ${sample.label}: aging=${result.aging} target=${result.target} (${result.region}) → ${result.status}`,
  );
}

for (const sample of noGamCases) {
  const result = classify('G241-Quetzaltenango', sample.end);
  const ok = result.status === sample.expect;
  console.log(
    `${ok ? 'OK' : 'FAIL'} ${sample.label}: aging=${result.aging} target=${result.target} (${result.region}) → ${result.status}`,
  );
}
