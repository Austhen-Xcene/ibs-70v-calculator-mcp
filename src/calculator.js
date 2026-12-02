/**
 * 70V line audio system math — pure functions, no I/O.
 *
 * Domain references:
 *   - 70V (70.7 V RMS) constant-voltage distribution; PA-2150 e trafos IBS não aceitam 100V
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
 * Amplificador de linha 70V da IBS Áudio, conforme o manual do PA-2150:
 * estéreo, 2 canais × 150 W RMS (300 W total), saída 70V em cada canal.
 */
const AMPLIFIER = {
  model: "PA-2150",
  channels: 2,
  power_per_channel_w: 150,
  total_power_w: 300,
  url: "https://www.ibsaudio.com.br/pa-2150",
};

const HEADROOM = 0.20;       // folga padrão de som ambiente: potência mínima = soma dos taps × 1,2
const MAX_TAPS_PER_CHANNEL = AMPLIFIER.power_per_channel_w / (1 + HEADROOM); // 125 W de taps
const LINE_VOLTAGE = 70.7;   // 70V RMS nominal (peak 100V)
const LINE_VOLTAGE_NOTE =
  `${AMPLIFIER.model} e transformadores de linha IBS: somente 70V / 70,7V. Não usar em linha de 100V.`;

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
      `Use recommend_amplifier(zones=[{ num_speakers: ${num_speakers}, tap_watts: ${tap_watts} }]) para saber quantos ` +
      `${AMPLIFIER.model} são necessários. Se o sistema tiver zonas com volume independente, informe um item por zona.`,
  };

  return result;
}

// ----------------------------------------------------------------------------
// Tool 2 — recommend_amplifier
// ----------------------------------------------------------------------------

export function recommendAmplifier(zones, prefer_redundancy = false, line_voltage_v) {
  if (line_voltage_v !== undefined && line_voltage_v !== 70 && line_voltage_v !== LINE_VOLTAGE) {
    throw new Error(
      `line_voltage_v = ${line_voltage_v} V não é atendida: o ${AMPLIFIER.model} e os transformadores de linha IBS ` +
      "são somente 70V / 70,7V e não aceitam 100V"
    );
  }
  if (!Array.isArray(zones) || zones.length === 0) {
    throw new Error(
      "zones must be a non-empty array of { num_speakers, tap_watts } " +
      "(since 2.0.0 total_wattage is no longer accepted: speakers cannot be split between channels)"
    );
  }

  const plan = zones.map((zone, i) => planZone(zone, i));
  const base = sizeAmplifiers(plan.map((z) => z.num_speakers), plan);

  const num_speakers = plan.reduce((sum, z) => sum + z.num_speakers, 0);
  const total_load_w = plan.reduce((sum, z) => sum + z.num_speakers * z.tap_watts, 0);
  const total_power_w = base.units * AMPLIFIER.total_power_w;

  return {
    inputs: {
      zones: plan.map(({ name, num_speakers: n, tap_watts }) => ({ name, num_speakers: n, tap_watts })),
      prefer_redundancy,
    },
    rule: {
      headroom_pct: HEADROOM * 100,
      max_load_per_channel_w: AMPLIFIER.power_per_channel_w,
      max_taps_per_channel_w: MAX_TAPS_PER_CHANNEL,
      reasoning:
        "Carga de cada canal (soma dos taps × 1,2, 20% de folga) não passa de 150 W. " +
        "Uma caixa não se divide entre canais e cada zona ocupa canais próprios.",
    },
    totals: {
      num_speakers,
      total_speaker_load_w: round(total_load_w, 2),
      total_with_headroom_w: round(withHeadroom(total_load_w), 2),
    },
    recommendation: {
      model: AMPLIFIER.model,
      line_voltage_note: LINE_VOLTAGE_NOTE,
      units: base.units,
      channels_used: base.channels_used,
      channels_available: base.units * AMPLIFIER.channels,
      channels_per_unit: AMPLIFIER.channels,
      power_per_channel_w: AMPLIFIER.power_per_channel_w,
      total_power_w,
      utilization_pct: round((total_load_w / total_power_w) * 100, 1),
    },
    zones: plan,
    redundancy: prefer_redundancy ? planRedundancy(plan) : null,
    product_url: AMPLIFIER.url,
  };
}

/** Canais que uma zona ocupa: caixas inteiras, no máximo 150 W (com folga) por canal. */
function planZone(zone, index) {
  const label = `zones[${index}]`;
  const num_speakers = zone?.num_speakers;
  const tap_watts = zone?.tap_watts;
  if (!Number.isInteger(num_speakers) || num_speakers <= 0) {
    throw new Error(`${label}.num_speakers must be integer > 0`);
  }
  if (!Number.isFinite(tap_watts) || tap_watts <= 0) {
    throw new Error(`${label}.tap_watts must be > 0`);
  }
  const max_speakers_per_channel = Math.floor(
    AMPLIFIER.power_per_channel_w / (tap_watts * (1 + HEADROOM)) + 1e-9
  );
  if (max_speakers_per_channel < 1) {
    throw new Error(
      `${label}.tap_watts = ${tap_watts} W não cabe em um canal do ${AMPLIFIER.model} ` +
      `(máximo ${MAX_TAPS_PER_CHANNEL} W de taps por canal, com 20% de folga)`
    );
  }
  return {
    name: zone.name ? String(zone.name) : `Zona ${index + 1}`,
    num_speakers,
    tap_watts,
    max_speakers_per_channel,
    channels: Math.ceil(num_speakers / max_speakers_per_channel),
  };
}

/** Canais e unidades para uma quantidade de caixas por zona (zona sem caixas não ocupa canal). */
function sizeAmplifiers(speakers_by_zone, plan) {
  const channels_used = speakers_by_zone.reduce(
    (sum, n, i) => sum + Math.ceil(n / plan[i].max_speakers_per_channel),
    0
  );
  return { channels_used, units: Math.ceil(channels_used / AMPLIFIER.channels) };
}

/** Redundância A+B: as caixas de cada zona são divididas entre dois grupos de amplificadores. */
function planRedundancy(plan) {
  const group_a = plan.map((z) => Math.ceil(z.num_speakers / 2));
  const group_b = plan.map((z) => Math.floor(z.num_speakers / 2));
  const a = sizeAmplifiers(group_a, plan);
  const b = sizeAmplifiers(group_b, plan);
  const uncovered = plan.filter((z) => z.num_speakers < 2).map((z) => z.name);

  if (b.units === 0) {
    return {
      possible: false,
      notes: "Redundância A+B exige ao menos uma zona com 2 caixas ou mais.",
    };
  }

  return {
    possible: true,
    model: AMPLIFIER.model,
    units: a.units + b.units,
    group_a: { speakers_by_zone: group_a, channels_used: a.channels_used, units: a.units },
    group_b: { speakers_by_zone: group_b, channels_used: b.channels_used, units: b.units },
    zones_without_redundancy: uncovered,
    notes:
      "Intercale no ambiente as caixas dos grupos A e B, em linhas e amplificadores separados. " +
      "Na falha de um amplificador, o outro grupo continua tocando. Não é reserva automática (standby).",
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
