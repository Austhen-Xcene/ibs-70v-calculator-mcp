#!/usr/bin/env node
/**
 * IBS 70V Calculator MCP Server
 *
 * Exposes 3 tools for commercial / distributed audio system design:
 *   - calculate_70v_system
 *   - recommend_amplifier
 *   - calculate_cable_loss
 *
 * Domain logic embedded — no network calls, no external data.
 * References:
 *   - 70V (70.7 V RMS) constant-voltage distribution (NEMA / IEC 60268)
 *
 * IBS PA-2150 e transformadores de linha IBS: somente 70V / 70,7V (não aceitam 100V).
 *   - ABNT NBR 10152:2017 (acoustic comfort, ambient noise levels)
 *   - AWG resistance table (NIST / IEC 60228)
 *
 * (c) 2026 IBS Áudio — MIT license.
 */

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  calculate70vSystem,
  recommendAmplifier,
  calculateCableLoss,
} from "./calculator.js";

// ----------------------------------------------------------------------------
// Server
// ----------------------------------------------------------------------------

const server = new Server(
  {
    name: "ibs-70v-calculator-mcp",
    version: "2.0.2",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// ----------------------------------------------------------------------------
// Tool definitions
// ----------------------------------------------------------------------------

const TOOLS = [
  {
    name: "calculate_70v_system",
    description:
      "Calcula um sistema de sonorização 70V para som ambiente (não calcula margem específica de paging ou emergência). " +
      "Retorna a soma dos taps, a potência mínima do amplificador (folga padrão de som ambiente de 20%: soma dos taps × 1,2), densidade W/m², número recomendado de zonas, " +
      "potência por alto-falante (tap), e nível sonoro estimado (SPL) com referência a ABNT NBR 10152:2017. " +
      "Use para dimensionar restaurantes, lojas, academias, escritórios, hospitais, escolas, igrejas.",
    inputSchema: {
      type: "object",
      properties: {
        area_m2: {
          type: "number",
          description: "Área a ser sonorizada em metros quadrados (m²). Ex: 100 para restaurante médio.",
          minimum: 1,
          maximum: 100000,
        },
        num_speakers: {
          type: "integer",
          description:
            "Quantidade de alto-falantes a instalar. Regra prática: 1 falante a cada 15-25 m² em teto de 2.7-3.5m.",
          minimum: 1,
          maximum: 1000,
        },
        tap_watts: {
          type: "number",
          description:
            "Potência (tap) selecionada por alto-falante em W. Valores típicos 70V: 0.5, 1, 2, 3, 5, 7.5, 10, 15, 20, 30 W. Default sugerido: 6 W.",
          minimum: 0.25,
          maximum: 60,
          default: 6,
        },
        environment_type: {
          type: "string",
          description:
            "Tipo de ambiente para sugerir SPL alvo conforme ABNT NBR 10152:2017. Opcional.",
          enum: [
            "restaurante",
            "loja",
            "academia",
            "escritorio",
            "hospital",
            "escola_sala",
            "escola_corredor",
            "igreja",
            "hotel_lobby",
            "supermercado",
            "industria_leve",
          ],
        },
      },
      required: ["area_m2", "num_speakers", "tap_watts"],
    },
  },
  {
    name: "recommend_amplifier",
    description:
      "Calcula quantos amplificadores de linha 70V IBS PA-2150 (2 canais × 150 W RMS, 300 W total) o sistema precisa. " +
      "O PA-2150 e os transformadores de linha IBS são somente 70V / 70,7V: não atendem linha de 100V. " +
      "Informe as zonas (quantidade de caixas e tap de cada uma). Aplica 20% de folga de som ambiente, limita cada canal a 150 W " +
      "já com a folga (125 W de taps), não divide caixa entre canais e dá canais próprios a cada zona. " +
      "Use após calculate_70v_system.",
    inputSchema: {
      type: "object",
      properties: {
        zones: {
          type: "array",
          minItems: 1,
          description:
            "Zonas do sistema (um item por zona com volume independente; sistema de zona única = um item).",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Nome da zona. Opcional." },
              num_speakers: { type: "integer", minimum: 1, maximum: 1000, description: "Caixas na zona." },
              tap_watts: {
                type: "number",
                minimum: 0.25,
                maximum: 125,
                description: "Tap por caixa em W (sem folga; a ferramenta aplica os 20%).",
              },
            },
            required: ["num_speakers", "tap_watts"],
          },
        },
        prefer_redundancy: {
          type: "boolean",
          description:
            "Se true, calcula também a redundância A+B (caixas de cada zona divididas entre amplificadores separados). Default false.",
          default: false,
        },
        line_voltage_v: {
          type: "number",
          description:
            "Tensão da linha. Opcional; somente 70 ou 70.7 (padrão). O PA-2150 não atende linha de 100V: outro valor devolve erro.",
        },
      },
      required: ["zones"],
    },
  },
  {
    name: "calculate_cable_loss",
    description:
      "Calcula a perda de potência (dB e %) em uma linha 70V causada pela resistência do cabo. " +
      "Considera distância, bitola AWG e potência transportada. Regra de ouro: perda < 0.5 dB (~10%) é aceitável; " +
      ">1 dB exige bitola maior. Retorna perda em watts, dB, percentual, queda de tensão e bitola recomendada se houver problema.",
    inputSchema: {
      type: "object",
      properties: {
        distance_m: {
          type: "number",
          description: "Comprimento ONE-WAY do cabo em metros (do amplificador ao último falante da linha).",
          minimum: 1,
          maximum: 5000,
        },
        gauge: {
          type: "string",
          description:
            "Bitola AWG do cabo. Bitolas comuns para 70V: 18 AWG (curto, ≤50m), 16 AWG (médio, ≤150m), 14 AWG (longo, ≤300m), 12 AWG (muito longo).",
          enum: ["10", "12", "14", "16", "18", "20", "22"],
        },
        wattage: {
          type: "number",
          description: "Potência total transportada por esta linha em watts.",
          minimum: 1,
          maximum: 5000,
        },
      },
      required: ["distance_m", "gauge", "wattage"],
    },
  },
];

// ----------------------------------------------------------------------------
// Handlers
// ----------------------------------------------------------------------------

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS,
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result;

    switch (name) {
      case "calculate_70v_system":
        result = calculate70vSystem(
          Number(args.area_m2),
          Number(args.num_speakers),
          Number(args.tap_watts),
          args.environment_type
        );
        break;

      case "recommend_amplifier":
        result = recommendAmplifier(
          Array.isArray(args.zones)
            ? args.zones.map((z) => ({
                name: z?.name,
                num_speakers: Number(z?.num_speakers),
                tap_watts: Number(z?.tap_watts),
              }))
            : args.zones,
          Boolean(args.prefer_redundancy),
          args.line_voltage_v === undefined ? undefined : Number(args.line_voltage_v)
        );
        break;

      case "calculate_cable_loss":
        result = calculateCableLoss(
          Number(args.distance_m),
          String(args.gauge),
          Number(args.wattage)
        );
        break;

      default:
        throw new Error(`Unknown tool: ${name}`);
    }

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (err) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Error in ${name}: ${err.message}`,
        },
      ],
    };
  }
});

// ----------------------------------------------------------------------------
// Boot
// ----------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stderr so it doesn't interfere with stdio protocol on stdout
  console.error("[ibs-70v-calculator-mcp] running on stdio");
}

main().catch((err) => {
  console.error("[ibs-70v-calculator-mcp] fatal:", err);
  process.exit(1);
});
