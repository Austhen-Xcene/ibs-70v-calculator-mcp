# IBS 70V Calculator MCP

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-green.svg)](https://nodejs.org)
[![MCP](https://img.shields.io/badge/MCP-1.0-blue.svg)](https://modelcontextprotocol.io)

**Model Context Protocol (MCP) server** for designing 70V (70.7 V) constant-voltage audio systems — sizing, amplifier recommendation, and cable loss calculation.

> **70 V only:** the IBS PA-2150 amplifier and IBS line transformers work on 70 V / 70.7 V lines only. They do not accept 100 V lines. All calculations in this package assume 70.7 V.

Built and maintained by **[IBS Áudio](https://ibsaudio.com.br)** — Brazilian manufacturer of commercial audio equipment, founded in 2019. Domain logic embedded; no external API calls; works offline.

---

## What it does

Exposes three tools to any MCP-compatible client (Claude Desktop, Cursor, Cline, Continue, custom agents):

| Tool | Purpose |
| --- | --- |
| `calculate_70v_system` | Sizes a distributed audio system: total wattage, zones, SPL estimate, headroom, ABNT NBR 10152 compliance |
| `recommend_amplifier` | Counts how many IBS PA-2150 70V amplifiers (2 × 150 W) the zones need, with optional A+B redundancy |
| `calculate_cable_loss` | Computes power loss in dB / %, voltage drop, and recommends a larger AWG if loss exceeds 0.5 dB |

All calculations follow:
- 70V (70.7 V RMS) constant-voltage distribution (NEMA / IEC 60268-5)
- **ABNT NBR 10152:2017** — Brazilian acoustic comfort standard
- AWG copper resistance @ 20°C (NIST / IEC 60228)

**Default headroom (background music):** 20% — each amplifier channel carries at most 150 W including headroom (sum of taps × 1.2, i.e. 125 W of taps). A speaker is never split between channels and each zone gets its own channels. This tool has no separate paging/emergency margin.

> **Breaking change in 2.0.0:** `recommend_amplifier` takes `zones` instead of `total_wattage`, and its output now reports PA-2150 unit counts.

---

## Install

### Global (recommended)

```bash
npm install -g ibs-70v-calculator-mcp
```

### From source

```bash
git clone https://github.com/Austhen-Xcene/ibs-70v-calculator-mcp.git
cd ibs-70v-calculator-mcp
npm install
npm link
```

### Run tests

```bash
npm test
```

---

## Claude Desktop config

Add this entry to your `claude_desktop_config.json`:

**macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
**Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
**Linux:** `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "ibs-70v-calculator": {
      "command": "npx",
      "args": ["-y", "ibs-70v-calculator-mcp"]
    }
  }
}
```

Or, if installed globally:

```json
{
  "mcpServers": {
    "ibs-70v-calculator": {
      "command": "ibs-70v-calculator-mcp"
    }
  }
}
```

Restart Claude Desktop. Open a new conversation and type *"Use the IBS 70V calculator to..."* — the tools will appear automatically.

---

## Examples

### Example 1 — Restaurante 100 m² (background music)

> "Tenho um restaurante de 100 m² com pé-direito de 3 m. Quero 8 alto-falantes de teto a 6 W cada para música ambiente. Calcule o sistema e sugira amplificador IBS."

The agent will call:

```jsonc
calculate_70v_system({
  area_m2: 100,
  num_speakers: 8,
  tap_watts: 6,
  environment_type: "restaurante"
})
// → 48 W de carga, 57,6 W de potência mínima (folga 20%), 1 zona, SPL ~90,8 dB @ ouvinte
// → NBR 10152: acima do recomendado (paging 75 dB): dá para reduzir o tap

recommend_amplifier({ zones: [{ num_speakers: 8, tap_watts: 6 }] })
// → 1× PA-2150, 1 canal usado (até 20 caixas de 6 W por canal), utilização 16%
```

---

### Example 2 — Academia 200 m² (alta SPL para música motivacional)

> "Academia 200 m² com 12 caixas de teto a 10 W cada. Cabo de 80 m do rack até o último falante. Que amplificador IBS usar e qual bitola de cabo?"

```jsonc
calculate_70v_system({
  area_m2: 200,
  num_speakers: 12,
  tap_watts: 10,
  environment_type: "academia"
})
// → 120 W de carga, 144 W de potência mínima (folga 20%), 2 zonas recomendadas
// → SPL ~91,8 dB (acima do recomendado para academia)

recommend_amplifier({ zones: [{ num_speakers: 12, tap_watts: 10 }] })
// → 1× PA-2150, 1 canal usado (12 × 10 W × 1,2 = 144 W ≤ 150 W), utilização 40%

calculate_cable_loss({ distance_m: 80, gauge: "16", wattage: 120 })
// → Perda 0.21 dB (4.8%) — OK, dentro do aceitável
```

---

### Example 3 — Supermercado 1.500 m² (redundância A+B)

> "Supermercado de 1.500 m² com 60 alto-falantes a 15 W cada. Quero som ambiente com redundância A/B. Linha mais longa: 250 m em cabo 14 AWG."

```jsonc
calculate_70v_system({
  area_m2: 1500,
  num_speakers: 60,
  tap_watts: 15,
  environment_type: "supermercado"
})
// → 900 W de carga, 1080 W de potência mínima (folga 20%), 10 zonas
// → SPL ~91,8 dB (acima do recomendado para supermercado)

recommend_amplifier({ zones: [{ num_speakers: 60, tap_watts: 15 }], prefer_redundancy: true })
// → 4× PA-2150, 8 canais (8 caixas de 15 W por canal), utilização 75%
// → Redundância A+B: grupos de 30 caixas, 2× PA-2150 em cada (4 no total)

// cabo: calcule por linha (por canal). Canal cheio = 8 × 15 W = 120 W
calculate_cable_loss({ distance_m: 250, gauge: "14", wattage: 120 })
// → Perda 0.41 dB (9%) — OK, dentro do aceitável (<0.5 dB)
```

---

## Reference — IBS Áudio 70V amplifier

| Model | Type | Channels | Power per channel | Total | Output |
| --- | --- | --- | --- | --- | --- |
| PA-2150 | Stereo, class AB | 2 | 150 W RMS | 300 W RMS | 70V line on each channel (not 100V) |

Product page: [ibsaudio.com.br/pa-2150](https://www.ibsaudio.com.br/pa-2150)

---

## Reference — ABNT NBR 10152:2017 levels

| Ambiente | NC máx (dB(A)) | BGM alvo | Paging alvo |
| --- | --- | --- | --- |
| Hospital (enfermaria) | 40 | 50 | 65 |
| Escritório | 45 | 55 | 68 |
| Restaurante | 50 | 65 | 75 |
| Loja | 55 | 68 | 78 |
| Igreja | 45 | 65 | 78 |
| Hotel lobby | 50 | 62 | 72 |
| Supermercado | 55 | 68 | 80 |
| Academia | 60 | 80 | 85 |
| Indústria leve | 65 | — | 88 |

---

## Tool schemas

### `calculate_70v_system`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `area_m2` | number | yes | Área em m² (1-100 000) |
| `num_speakers` | integer | yes | Quantidade de alto-falantes (1-1000) |
| `tap_watts` | number | yes | Tap por falante em W (0.25-60) |
| `environment_type` | enum | no | Tipo de ambiente para checagem NBR 10152 |

### `recommend_amplifier`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `zones` | array | yes | Um item por zona: `{ num_speakers, tap_watts, name? }`. Tap sem folga, até 125 W |
| `prefer_redundancy` | boolean | no | Calcular também a redundância A+B |
| `line_voltage_v` | number | no | Tensão da linha: somente `70` ou `70.7` (padrão). Outro valor, como `100`, devolve erro |

### `calculate_cable_loss`

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `distance_m` | number | yes | Comprimento one-way em metros |
| `gauge` | enum | yes | AWG: 10, 12, 14, 16, 18, 20, 22 |
| `wattage` | number | yes | Potência transportada em W |

---

## Architecture

```
src/
├── index.js        # MCP server (stdio transport, tool routing)
└── calculator.js   # Pure domain functions, no I/O — 100% testable
test/
└── calculator.test.js  # node:test, no deps
```

Zero runtime dependencies beyond `@modelcontextprotocol/sdk`.

---

## Contributing

Pull requests welcome — particularly for more environment presets from international standards (ANSI S12.2, ISO 7240), or improvements to SPL calculation (room acoustics, RT60).

```bash
git clone https://github.com/Austhen-Xcene/ibs-70v-calculator-mcp.git
cd ibs-70v-calculator-mcp
npm install
npm test
```

---

## License

MIT © 2026 [IBS Áudio](https://ibsaudio.com.br) / Austhen-Xcene

---

## Disclaimer

This calculator provides engineering estimates suitable for system design and quoting. Final installation must be verified by a qualified audio engineer with site measurements. SPL calculations assume free-field conditions and do not account for room acoustics, reverberation, or speaker dispersion patterns. For voice evacuation (NFPA 72 / NBR 17240) systems, additional certification is required.
