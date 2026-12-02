# Publicar no npm

A publicação usa **Trusted Publishing** (OIDC): não há token guardado no GitHub.

## Configuração (uma vez, no npmjs.com)

Pacote `ibs-70v-calculator-mcp` → **Settings** → **Trusted Publisher** → **GitHub Actions**:

| Campo | Valor |
|---|---|
| Organization or user | `Austhen-Xcene` |
| Repository | `ibs-70v-calculator-mcp` |
| Workflow filename | `publish.yml` |
| Environment | em branco |

Se a tela pedir as ações permitidas, marque `npm publish`.

Depois da primeira publicação bem-sucedida, apague o secret antigo:
`gh secret delete NPM_TOKEN --repo Austhen-Xcene/ibs-70v-calculator-mcp`

## Publicar uma versão

1. Suba a versão no `package.json` e faça push na `main`.
2. Crie a release com a tag igual à versão (ex.: `v2.0.1`):
   `gh release create v2.0.1 --target main --title v2.0.1 --notes "..."`
3. O workflow roda os testes, confere a tag e publica.
