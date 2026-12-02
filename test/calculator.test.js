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
  assert.match(r.next_step, /total_wattage=48\)/);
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

test("recommend_amplifier — 60W → PWM120", () => {
  const r = recommendAmplifier(60);
  assert.equal(r.recommendation.model, "PWM120");
  assert.equal(r.recommendation.utilization_pct, 50);
});

test("recommend_amplifier — folga de 20%: potência mínima = soma dos taps × 1,2", () => {
  const limite = recommendAmplifier(100); // 100 × 1,2 = 120 W: ainda cabe no PWM120
  assert.equal(limite.rule.headroom_pct, 20);
  assert.equal(limite.rule.required_amp_nominal_w, 120);
  assert.equal(limite.recommendation.model, "PWM120");
  assert.equal(recommendAmplifier(101).recommendation.model, "PWM250");
});

test("recommend_amplifier — 200W → PWM250", () => {
  const r = recommendAmplifier(200);
  assert.equal(r.recommendation.model, "PWM250");
});

test("recommend_amplifier — 1000W com redundancy → PWM1250 + 2× alternativa", () => {
  const r = recommendAmplifier(1000, true);
  assert.equal(r.recommendation.model, "PWM1250");
  const redundancy = r.alternatives.find((a) => a.configuration === "redundancy_2x");
  assert.ok(redundancy, "should suggest 2× redundancy");
});

test("recommend_amplifier — redundância aplica a mesma folga em cada amplificador", () => {
  const r = recommendAmplifier(400, true); // 200 W por amp × 1,2 = 240 W
  const redundancy = r.alternatives.find((a) => a.configuration === "redundancy_2x");
  assert.equal(redundancy.model, "2× PWM250");
});

test("recommend_amplifier — excede catálogo retorna erro", () => {
  const r = recommendAmplifier(5000);
  assert.ok(r.error, "should return error for oversized load");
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
