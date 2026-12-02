import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculate70vSystem,
  recommendAmplifier,
  calculateCableLoss,
} from "../src/calculator.js";

test("calculate_70v_system — restaurante 100m² / 8 falantes / 6W", () => {
  const r = calculate70vSystem(100, 8, 6, "restaurante");
  assert.equal(r.system.total_speaker_load_w, 48);
  assert.equal(r.system.total_with_headroom_w, 57.6);
  assert.equal(r.system.headroom_pct, 20);
  assert.match(r.next_step, /zones=\[\{ num_speakers: 8, tap_watts: 6 \}\]/);
  assert.equal(r.inputs.environment_type, "restaurante");
  assert.ok(r.abnt_nbr_10152, "should include NBR 10152 data");
  assert.equal(r.abnt_nbr_10152.nc_dba_max, 50);
});

test("calculate_70v_system — academia 200m² / 12 falantes / 10W", () => {
  const r = calculate70vSystem(200, 12, 10, "academia");
  assert.equal(r.system.total_speaker_load_w, 120);
  assert.equal(r.system.total_with_headroom_w, 144);
  assert.ok(r.system.recommended_zones >= 1);
});

test("calculate_70v_system — rejeita inputs inválidos", () => {
  assert.throws(() => calculate70vSystem(0, 8, 6), /area_m2/);
  assert.throws(() => calculate70vSystem(100, 0, 6), /num_speakers/);
  assert.throws(() => calculate70vSystem(100, 8, 0), /tap_watts/);
});

const zona = (num_speakers, tap_watts) => ({ num_speakers, tap_watts });

test("recommend_amplifier — só PA-2150: 8 × 6 W = 1 unidade, 1 canal", () => {
  const r = recommendAmplifier([zona(8, 6)]);
  assert.equal(r.recommendation.model, "PA-2150");
  assert.equal(r.recommendation.units, 1);
  assert.equal(r.recommendation.channels_used, 1);
  assert.equal(r.recommendation.total_power_w, 300);
  assert.equal(r.recommendation.utilization_pct, 16);
  assert.equal(r.redundancy, null);
  assert.doesNotMatch(JSON.stringify(r), /PWM|LM ?\d/);
});

test("recommend_amplifier — limite do canal: 12 caixas de 10 W por canal, 24 por unidade", () => {
  assert.equal(recommendAmplifier([zona(12, 10)]).recommendation.channels_used, 1);
  assert.equal(recommendAmplifier([zona(13, 10)]).recommendation.channels_used, 2);
  assert.equal(recommendAmplifier([zona(24, 10)]).recommendation.units, 1);
  assert.equal(recommendAmplifier([zona(25, 10)]).recommendation.units, 2);
  assert.equal(recommendAmplifier([zona(1, 125)]).recommendation.units, 1);
});

test("recommend_amplifier — caixa não se divide entre canais", () => {
  // 6 × 40 W = 240 W (288 W com folga) caberia em 300 W, mas só cabem 3 caixas por canal
  assert.equal(recommendAmplifier([zona(6, 40)]).recommendation.units, 1);
  // 4 × 60 W = 288 W com folga, porém 2 caixas (144 W) por canal; a 5ª exige outro canal
  assert.equal(recommendAmplifier([zona(5, 60)]).recommendation.units, 2);
  // 3 × 70 W: 252 W com folga, mas uma só caixa por canal
  assert.equal(recommendAmplifier([zona(3, 70)]).recommendation.channels_used, 3);
});

test("recommend_amplifier — cada zona ocupa canais próprios", () => {
  const r = recommendAmplifier([zona(2, 5), zona(2, 5), zona(2, 5)]);
  assert.equal(r.recommendation.channels_used, 3);
  assert.equal(r.recommendation.units, 2);
  assert.equal(r.totals.total_with_headroom_w, 36);
  assert.equal(r.zones[2].name, "Zona 3");
});

test("recommend_amplifier — 60 × 15 W = 4 unidades; redundância A+B = 2 + 2", () => {
  const r = recommendAmplifier([zona(60, 15)], true);
  assert.equal(r.recommendation.units, 4);
  assert.equal(r.redundancy.units, 4);
  assert.equal(r.redundancy.group_a.units, 2);
  assert.equal(r.redundancy.group_b.units, 2);
});

test("recommend_amplifier — redundância exige segunda unidade e avisa zona de 1 caixa", () => {
  const r = recommendAmplifier([zona(8, 6), zona(1, 10)], true);
  assert.equal(r.recommendation.units, 1);
  assert.equal(r.redundancy.units, 2);
  assert.deepEqual(r.redundancy.zones_without_redundancy, ["Zona 2"]);
  assert.equal(recommendAmplifier([zona(1, 10)], true).redundancy.possible, false);
});

test("recommend_amplifier — rejeita entradas inválidas e o contrato antigo", () => {
  assert.throws(() => recommendAmplifier(60), /total_wattage is no longer accepted/);
  assert.throws(() => recommendAmplifier([]), /zones/);
  assert.throws(() => recommendAmplifier([zona(0, 10)]), /num_speakers/);
  assert.throws(() => recommendAmplifier([zona(1, 0)]), /tap_watts/);
  assert.throws(() => recommendAmplifier([zona(1, 126)]), /não cabe em um canal/);
});

test("calculate_cable_loss — 50m 16AWG 100W = baixa perda", () => {
  const r = calculateCableLoss(50, "16", 100);
  assert.ok(r.losses.power_loss_db < 0.5);
  assert.equal(r.recommendation.status, "ok");
});

test("calculate_cable_loss — 200m 18AWG 100W = atenção + sugere bitola maior", () => {
  const r = calculateCableLoss(200, "18", 100);
  assert.ok(r.losses.power_loss_db > 0.5);
  assert.notEqual(r.recommendation.status, "ok");
  assert.ok(r.recommendation.recommended_gauge_awg, "should suggest a thicker gauge");
});

test("calculate_cable_loss — 500m 22AWG 1000W = crítico (sem solução AWG)", () => {
  const r = calculateCableLoss(500, "22", 1000);
  assert.equal(r.recommendation.status, "critico");
  assert.ok(r.losses.power_loss_db > 1);
});

test("calculate_cable_loss — AWG inválido lança erro", () => {
  assert.throws(() => calculateCableLoss(100, "99", 100), /Unsupported AWG/);
});

test("recommend_amplifier — PA-2150 é somente 70V: linha de 100V devolve erro claro", () => {
  assert.throws(() => recommendAmplifier([zona(8, 6)], false, 100), /somente 70V \/ 70,7V e não aceitam 100V/);
  for (const v of [undefined, 70, 70.7]) {
    const r = recommendAmplifier([zona(8, 6)], false, v);
    assert.equal(r.recommendation.units, 1);
    assert.match(r.recommendation.line_voltage_note, /somente 70V/);
  }
});
