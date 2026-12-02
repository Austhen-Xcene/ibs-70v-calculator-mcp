/**
 * 70V line audio system math — pure functions, no I/O.
 *
 * Domain references:
 *   - 70V (USA) / 100V (IEC) constant-voltage distribution
 *   - ABNT NBR 10152:2017 — Acoustics: noise levels for acoustic comfort
 *   - AWG resistance @ 20°C (NIST / IEC 60228 copper)
 *   - Folga padrão de som ambiente: 20% (potência mínima = soma dos taps × 1,2)
 */

// ----------------------------------------------------------------------------
// Constants
// ----------------------------------------------------------------------------

/**
 * AWG copper resistance in ohms per 1000 meters (round-trip is 2×).
 * Source: NIST table @ 20°C, solid copper.
 */
const AWG_OHMS_PER_KM = {
  10: 3.277,
  12: 5.211,
  14: 8.286,
  16: 13.17,
  18: 20.95,
  20: 33.31,
  22: 52.96,
};

/**
 * Recommended SPL (dB SPL) targets per environment, derived from ABNT NBR 10152:2017
 * acoustic comfort levels (typically background music sits 5-10 dB above NC noise floor,
 * paging sits 10-15 dB above ambient for intelligibility).
 */
const SPL_TARGETS = {
  restaurante:       { nc_dba: 50, bgm_spl: 65, paging_spl: 75, ref: "NBR 10152 §5 — restaurantes" },
  loja:              { nc_dba: 55, bgm_spl: 68, paging_spl: 78, ref: "NBR 10152 §5 — lojas/comércio" },
  academia:          { nc_dba: 60, bgm_spl: 80, paging_spl: 85, ref: "NBR 10152 §5 — ginásios/esportes" },
  escritorio:        { nc_dba: 45, bgm_spl: 55, paging_spl: 68, ref: "NBR 10152 §5 — escritórios" },
  hospital:          { nc_dba: 40, bgm_spl: 50, paging_spl: 65, ref: "NBR 10152 §5 — hospitais (enfermarias)" },
  escola_sala:       { nc_dba: 40, bgm_spl: 0,  paging_spl: 70, ref: "NBR 10152 §5 — escolas (salas)" },
  escola_corredor:   { nc_dba: 50, bgm_spl: 60, paging_spl: 75, ref: "NBR 10152 §5 — escolas (circulação)" },
  igreja:            { nc_dba: 45, bgm_spl: 65, paging_spl: 78, ref: "NBR 10152 §5 — templos" },
  hotel_lobby:       { nc_dba: 50, bgm_spl: 62, paging_spl: 72, ref: "NBR 10152 §5 — hotéis (lobby)" },
  supermercado:      { nc_dba: 55, bgm_spl: 68, paging_spl: 80, ref: "NBR 10152 §5 — supermercados" },
  industria_leve:    { nc_dba: 65, bgm_spl: 0,  paging_spl: 88, ref: "NBR 10152 §5 — indústria leve" },
};

/**
 * Catálogo IBS Áudio — amplificadores 70V.
 * Valores nominais do catálogo oficial 2024.
 */
const IBS_AMPLIFIERS = [
  { model: "PWM120",  power_w: 120,  channels: 1, zones: 1, notes: "Compacto, salas pequenas, BGM" },
  { model: "PWM250",  power_w: 250,  channels: 1, zones: 1, notes: "Lojas médias, restaurantes pequenos" },
  { model: "PWM500",  power_w: 500,  channels: 1, zones: 1, notes: "Restaurantes, academias pequenas" },
  { model: "PWM1250", power_w: 1250, channels: 1, zones: 1, notes: "Áreas grandes, supermercados, indústrias" },
  { model: "PWM2500", power_w: 2500, channels: 1, zones: 1, notes: "Grandes instalações, shopping anchor" },
  { model: "PWM4x250", power_w: 1000, channels: 4, zones: 4, notes: "Multi-zona — restaurante c/ salões + bar + banheiro" },
  { model: "PWM4x500", power_w: 2000, channels: 4, zones: 4, notes: "Multi-zona grande — hotel, mall multi-loja" },
];

const HEADROOM = 0.20;       // folga padrão de som ambiente: potência mínima = soma dos taps × 1,2
const MAX_LOAD_RATIO = 1 / (1 + HEADROOM); // carga máxima equivalente (~83,3% do nominal)
const LINE_VOLTAGE = 70.7;   // 70V RMS nominal (peak 100V)

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function round(n, decimals = 2) {
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

/** Potência mínima do amplificador para uma soma de taps (arredonda ruído de ponto flutuante). */
function withHeadroom(load_w) {
  return round(load_w * (1 + HEADROOM), 6);
}

function dB(ratio) {
  return 10 * Math.log10(ratio);
}

// ----------------------------------------------------------------------------
// Tool 1 — calculate_70v_system
// ----------------------------------------------------------------------------

export function calculate70vSystem(area_m2, num_speakers, tap_watts, environment_type) {
  if (!Number.isFinite(area_m2) || area_m2 <= 0)       throw new Error("area_m2 must be > 0");
  if (!Number.isInteger(num_speakers) || num_speakers <= 0) throw new Error("num_speakers must be integer > 0");
  if (!Number.isFinite(tap_watts) || tap_watts <= 0)   throw new Error("tap_watts must be > 0");

  const total_speaker_load_w = num_speakers * tap_watts;
  const total_with_headroom_w = total_speaker_load_w * (1 + HEADROOM);

  const area_per_speaker = area_m2 / num_speakers;
  const watts_per_m2 = total_speaker_load_w / area_m2;

  // SPL approximation: assume ~89 dB SPL @ 1W @ 1m sensitivity (typical ceiling speaker),
  // average distance to listener = sqrt(area_per_speaker / π) (1.5m ceiling drop accounted).
  const avg_distance_m = Math.max(1.5, Math.sqrt(area_per_speaker / Math.PI));
  const spl_at_1m = 89 + dB(tap_watts);
  const spl_at_listener = spl_at_1m - 20 * Math.log10(avg_distance_m);
  // Sum of N incoherent sources at the listener (only nearest matters in practice)
  const estimated_spl_dba = round(spl_at_listener, 1);

  // Recommend zones: 1 zone every ~150 m² or every 8 speakers, whichever is greater
  const recommended_zones = Math.max(1, Math.ceil(Math.max(area_m2 / 150, num_speakers / 8)));

  // Coverage advisory
  let coverage_status = "ok";
  let coverage_advice = "Densidade adequada para sonorização ambiental.";
  if (area_per_speaker > 30) {
    coverage_status = "subdimensionado";
    coverage_advice = `Cada falante cobre ${round(area_per_speaker, 1)} m² (>30 m²). Considere adicionar mais alto-falantes para uniformidade.`;
  } else if (area_per_speaker < 10) {
    coverage_status = "superdimensionado";
    coverage_advice = `Cada falante cobre ${round(area_per_speaker, 1)} m² (<10 m²). Pode reduzir quantidade ou tap para economizar.`;
  }

  const result = {
    inputs: {
      area_m2: round(area_m2, 2),
      num_speakers,
      tap_watts: round(tap_watts, 2),
      environment_type: environment_type || null,
    },
    system: {
      total_speaker_load_w: round(total_speaker_load_w, 2),
      total_with_headroom_w: round(total_with_headroom_w, 2),
      headroom_pct: HEADROOM * 100,
      watts_per_m2: round(watts_per_m2, 3),
      area_per_speaker_m2: round(area_per_speaker, 2),
      recommended_zones,
      line_voltage_v: LINE_VOLTAGE,
      line_impedance_ohms: round((LINE_VOLTAGE * LINE_VOLTAGE) / total_speaker_load_w, 2),
    },
    spl: {
      estimated_spl_dba_at_listener: estimated_spl_dba,
      avg_listener_distance_m: round(avg_distance_m, 2),
      assumption: "Sensibilidade típica falante de teto: 89 dB SPL @ 1W @ 1m. Cálculo em campo livre (sem reverberação).",
    },
    coverage: {
      status: coverage_status,
      advice: coverage_advice,
    },
    abnt_nbr_10152: environment_type && SPL_TARGETS[environment_type]
      ? {
          environment: environment_type,
          nc_dba_max: SPL_TARGETS[environment_type].nc_dba,
          recommended_bgm_spl_dba: SPL_TARGETS[environment_type].bgm_spl,
          recommended_paging_spl_dba: SPL_TARGETS[environment_type].paging_spl,
          reference: SPL_TARGETS[environment_type].ref,
          headroom_vs_paging_db: round(SPL_TARGETS[environment_type].paging_spl - estimated_spl_dba, 1),
          status:
            estimated_spl_dba >= SPL_TARGETS[environment_type].bgm_spl &&
            estimated_spl_dba <= SPL_TARGETS[environment_type].paging_spl + 3
              ? "adequado"
              : estimated_spl_dba < SPL_TARGETS[environment_type].bgm_spl
              ? "abaixo_do_minimo"
              : "acima_do_recomendado",
        }
      : null,
    next_step:
      `Use recommend_amplifier(total_wattage=${round(total_speaker_load_w, 2)}) para escolher o amplificador IBS. ` +
      `Passe a soma dos taps: a folga de ${HEADROOM * 100}% é aplicada por ele.`,
  };

  return result;
}

// ----------------------------------------------------------------------------
// Tool 2 — recommend_amplifier
// ----------------------------------------------------------------------------

export function recommendAmplifier(total_wattage, prefer_redundancy = false) {
  if (!Number.isFinite(total_wattage) || total_wattage <= 0) {
    throw new Error("total_wattage must be > 0");
  }

  const required_amp_power = withHeadroom(total_wattage);

  // Find smallest IBS amp with nominal power >= load + headroom
  const fits = IBS_AMPLIFIERS
    .filter((a) => a.power_w >= required_amp_power)
    .sort((a, b) => a.power_w - b.power_w);

  const primary = fits[0] || null;

  // Alternatives
  const alternatives = [];

  if (primary) {
    alternatives.push({
      configuration: "single",
      model: primary.model,
      total_power_w: primary.power_w,
      utilization_pct: round((total_wattage / primary.power_w) * 100, 1),
      channels: primary.channels,
      zones: primary.zones,
      notes: primary.notes,
    });
  }

  // Redundancy / paralelo: 2× amp menor cobrindo metade cada
  if (prefer_redundancy || total_wattage > 500) {
    const half_load = total_wattage / 2;
    const required_half = withHeadroom(half_load);
    const half_fits = IBS_AMPLIFIERS
      .filter((a) => a.power_w >= required_half && a.channels === 1)
      .sort((a, b) => a.power_w - b.power_w);
    if (half_fits[0]) {
      alternatives.push({
        configuration: "redundancy_2x",
        model: `2× ${half_fits[0].model}`,
        total_power_w: half_fits[0].power_w * 2,
        per_amp_load_w: round(half_load, 2),
        utilization_pct_per_amp: round((half_load / half_fits[0].power_w) * 100, 1),
        notes: `Redundância A+B. Falha de um amplificador = -3 dB (perda parcial, não total).`,
      });
    }
  }

  // Multi-zona se carga grande e usuário não pediu redundância
  const multi = IBS_AMPLIFIERS.find((a) => a.channels >= 4 && a.power_w >= required_amp_power);
  if (multi && !alternatives.some((alt) => alt.model === multi.model)) {
    alternatives.push({
      configuration: "multi_zone",
      model: multi.model,
      total_power_w: multi.power_w,
      channels: multi.channels,
      power_per_zone_w: round(multi.power_w / multi.channels, 1),
      notes: multi.notes,
    });
  }

  if (!primary && alternatives.length === 0) {
    return {
      inputs: { total_wattage: round(total_wattage, 2), prefer_redundancy },
      error: `Carga ${round(total_wattage, 2)} W excede o maior amplificador IBS single (PWM2500 = 2500 W). ` +
             `Considere dividir em múltiplos amplificadores ou usar configuração multi-rack. ` +
             `Contate IBS: contato@ibsaudio.com.br`,
    };
  }

  return {
    inputs: {
      total_wattage: round(total_wattage, 2),
      prefer_redundancy,
    },
    rule: {
      headroom_pct: HEADROOM * 100,
      max_load_ratio: round(MAX_LOAD_RATIO, 3),
      required_amp_nominal_w: round(required_amp_power, 2),
      reasoning: "Folga padrão de som ambiente: potência mínima do amplificador = soma dos taps × 1,2 (20% de folga).",
    },
    recommendation: alternatives[0],
    alternatives: alternatives.slice(1),
    catalog_url: "https://ibsaudio.com.br/categorias.html",
  };
}

// ----------------------------------------------------------------------------
// Tool 3 — calculate_cable_loss
// ----------------------------------------------------------------------------

export function calculateCableLoss(distance_m, gauge, wattage) {
  if (!Number.isFinite(distance_m) || distance_m <= 0) throw new Error("distance_m must be > 0");
  if (!Number.isFinite(wattage) || wattage <= 0)       throw new Error("wattage must be > 0");

  const gauge_key = String(gauge);
  const ohms_per_km = AWG_OHMS_PER_KM[gauge_key];
  if (!ohms_per_km) {
    throw new Error(`Unsupported AWG: ${gauge}. Supported: ${Object.keys(AWG_OHMS_PER_KM).join(", ")}`);
  }

  // Round-trip resistance (cabo é par, vai e volta)
  const total_resistance_ohms = (ohms_per_km / 1000) * distance_m * 2;

  // Current draw on 70V line: I = P / V
  const current_a = wattage / LINE_VOLTAGE;

  // Power dissipated in cable: P_loss = I² × R
  const power_loss_w = current_a * current_a * total_resistance_ohms;

  // Voltage drop: V_drop = I × R
  const voltage_drop_v = current_a * total_resistance_ohms;
  const voltage_at_load = LINE_VOLTAGE - voltage_drop_v;

  // Loss expressed as ratio (power delivered / power sent)
  const power_sent_w = wattage + power_loss_w;
  const loss_pct = (power_loss_w / power_sent_w) * 100;
  const loss_db = dB(power_sent_w / wattage); // positive number = loss

  // Recommendation
  let status = "ok";
  let advice = `Perda ${round(loss_db, 2)} dB (${round(loss_pct, 1)}%) — dentro do aceitável (<0.5 dB).`;
  let recommended_gauge = null;

  if (loss_db > 1.0) {
    status = "critico";
    advice = `Perda ${round(loss_db, 2)} dB (${round(loss_pct, 1)}%) excede 1 dB — perda audível e térmica significativa.`;
  } else if (loss_db > 0.5) {
    status = "atencao";
    advice = `Perda ${round(loss_db, 2)} dB (${round(loss_pct, 1)}%) acima de 0.5 dB — aceitável mas considere bitola maior.`;
  }

  if (status !== "ok") {
    // Suggest one or two AWG larger
    const sorted_awg = Object.keys(AWG_OHMS_PER_KM)
      .map(Number)
      .sort((a, b) => a - b); // 10, 12, 14, ...
    const current_idx = sorted_awg.indexOf(Number(gauge_key));
    for (let i = current_idx - 1; i >= 0; i--) {
      const try_gauge = String(sorted_awg[i]);
      const r2 = (AWG_OHMS_PER_KM[try_gauge] / 1000) * distance_m * 2;
      const pl2 = current_a * current_a * r2;
      const db2 = dB((wattage + pl2) / wattage);
      if (db2 <= 0.5) {
        recommended_gauge = try_gauge;
        advice += ` Recomendado: cabo ${try_gauge} AWG (perda ~${round(db2, 2)} dB).`;
        break;
      }
    }
  }

  return {
    inputs: {
      distance_m: round(distance_m, 2),
      gauge_awg: gauge_key,
      wattage: round(wattage, 2),
    },
    cable: {
      resistance_ohms_per_km: ohms_per_km,
      round_trip_resistance_ohms: round(total_resistance_ohms, 4),
      line_voltage_v: LINE_VOLTAGE,
    },
    losses: {
      current_a: round(current_a, 3),
      power_loss_w: round(power_loss_w, 3),
      power_loss_db: round(loss_db, 3),
      power_loss_pct: round(loss_pct, 2),
      voltage_drop_v: round(voltage_drop_v, 3),
      voltage_at_load_v: round(voltage_at_load, 2),
    },
    recommendation: {
      status,
      advice,
      recommended_gauge_awg: recommended_gauge,
      rule_of_thumb: "Perda <0.5 dB (~10%) = ok; 0.5-1 dB = atenção; >1 dB = trocar bitola.",
    },
  };
}
