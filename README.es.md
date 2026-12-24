<!-- Spanish translation of README.md (ES). Original: README.md -->

# BondProbe toolkit

[![CI](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml)

BondProbe (anteriormente Agent402) es una herramienta de código abierto para llamar y servir APIs pagadas x402, con el programa Bond v2 en la red principal de Solana (`Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`). El código del programa Bond v2 no tiene autoridad de actualización y coincide con una compilación reproducible del código fuente en este repositorio (Verifique el flujo de trabajo de construcción); no cobra tarifa de programa y utiliza USDC por defecto. Su administrador, un multisig Squads de 2-of-3 cuyos tres claves las posee el operador, puede pausar nuevos acuerdos (los acuerdos abiertos aún se liquidan), transferir la administración en dos pasos y cambiar los límites de cada token en un máximo del doble o la mitad por cambio, con efecto 48 horas después; no puede mover fondos bloqueados ni cambiar o detener acuerdos abiertos. Bond v2 ha tenido solo revisión interna y ninguna auditoría externa.

**Protección para compradores de pagos de agentes de IA sobre [x402](https://github.com/coinbase/x402):** revise la solicitud de pago del vendedor antes de que su agente pague, y en Solana, permita al vendedor bloquear un bono que su agente puede reclamar después de la liquidación si el acuerdo permanece abierto y el vendedor no marca la entrega en la cadena hasta el límite más un periodo de gracia. El programa no juzga el trabajo, y sin un árbitro el vendedor puede liberar el acuerdo antes de entonces, lo que devuelve el dinero de cada parte por su cuenta.

Herramientas de código abierto para pagos x402 en USDC en Solana y Base, ejecutadas en su propia máquina bajo reglas que usted establece: permita a su agente de IA pagar por APIs dentro de límites y listas de autorización, y acepte pagos por su API. También en Solana: verificaciones factuales de tokens, y PREQ (un token Token-2022) como pago opcional.

> Información factual basada en datos públicos en la cadena. No es asesoramiento de inversión.

Agent402 ahora es BondProbe: mismos mantenedores, mismas direcciones de programa de Solana ([guía de migración](https://github.com/bondprobe/bondprobe/blob/main/MIGRATING.md)).
BondProbe es un proyecto de código abierto independiente, no afiliado con `agent402.tools`, Havok Holdings LLC, `@agents402` u otros proyectos con nombres similares.

![Demo de 30 segundos en la red de prueba Base Sepolia: un vendedor precifica una ruta con pay-server y verifica su propio 402; un agente comprador con pay-mcp lo cotiza dentro de sus límites y paga 0.001 USDC de prueba](docs/assets/demo-30s.svg)

*Grabado en la red de prueba Base Sepolia con USDC de prueba; direcciones acortadas.*


## Antes de que su agente pague: verifique al vendedor
Lea la solicitud de pago x402 del vendedor (la respuesta HTTP 402) como lo hace un agente comprador, sin billetera y sin pagar:

- Desde una terminal o CI: `npx -y @bondprobe/pay-server check https://seller.example.com/paid`- ¿Usar un framework de agente en lugar de MCP? Otorgue al modelo una herramienta de verificación antes de pagar: [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) para el AI SDK y [`@bondprobe/langchain-tools`](packages/langchain-tools) para LangChain.js. Una solicitud sin encabezado de pago, nada firmado ni pagado.
- ¿No hay Node en el lado del agente? La misma verificación también es una ruta x402 pagada ejecutada por el desarrollador de la herramienta: `https://agent402-check402.agent402-ebc.workers.dev/x402/check402?url=<URL_de_vendedor>` (añada `&discovery=true` para /openapi.json y /.well-known/x402), 0.01 USD por solicitud en USDC en Solana o Base. Envía una solicitud sin encabezado de pago a la URL que le das (solo nombres de dominio https y públicos) y devuelve los mismos hallazgos que la CLI. La CLI sigue siendo gratuita.
- El [BondProbe Index](https://agent402index.com) verifica los endpoints GET listados en catálogos públicos de la misma manera cada noche (un GET sin encabezado de pago; los hosts con muchos endpoints están cubiertos en rotación; los endpoints POST se listan, no se solicitan) y muestra por host si los agentes de los compradores pueden pagar como se indica, además de una API JSON gratuita (lista de archivos: `/api/v0/index.json`). Para dejar fuera un host, abre un issue aquí.

## Después de que paga: bonos del vendedor (Solana)
Para un trabajo que toma minutos u horas, [BondProbe Bond v2](#bondprobe-bond-v2-solana-program-beta) permite al vendedor bloquear un bono cuando se abre la transacción. Si la transacción permanece abierta y el vendedor no marca la entrega en la cadena antes del límite más un periodo de gracia, cualquiera puede enviar la transacción de liquidación; después de esto, el comprador puede reclamar su depósito más el bono del vendedor; las herramientas `@bondprobe/pay-mcp` envían la transacción de liquidación sin intervención humana cuando el agente llama a `bond_v2_settle`. El programa no juzga la calidad: un vendedor que marca la entrega a tiempo mantiene su bono a menos que un árbitro decida lo contrario, y sin un árbitro el vendedor puede liberar la transacción antes del límite de marcado, devolviendo el dinero de cada parte. Repítelo en una rama local de mainnet, sin fondos reales: [`packages/pay-mcp/examples/bond-v2-demo`](packages/pay-mcp/examples/bond-v2-demo). Solo revisión interna, no auditado independientemente.

## Deja que tu agente AI pague por APIs
[`@bondprobe/pay-mcp`](packages/pay-mcp) es un servidor MCP que paga APIs x402 desde tu propia billetera, en USDC en Solana o Base, solo dentro de los límites por pago y diario, la lista de dominios autorizados y los destinatarios confiables que configures. Sin configuración, cada pago es rechazado. Los vendedores públicos los lee correctamente: [Works with](docs/works-with.md).

## Gana dinero con tu API[`@bondprobe/pay-server`](packages/pay-server) pone un precio x402 en una ruta que ya ejecutas: responde con un 402, tiene un facilitador verificar el pago, ejecuta tu manejador y solo liquidará si tu manejador tiene éxito. USDC en Solana, Base o ambos. Solo toma tu dirección pública de recepción (una clave opcional para firmar recibos está separada de tu billetera).

- Inicio: [Guía del vendedor](docs/getting-started.md#seller-get-paid-by-ai-agents) · [una ruta pagada](packages/pay-server/README.md#one-paid-route-with-input-checks-optional) · [acepta USDC en Base](packages/pay-server/README.md#accept-usdc-on-base-optional)
- Verifica tu propio 402 de la manera en que lee un agente comprador (sin billetera, nada pagado): `npx -y @bondprobe/pay-server check https://your-endpoint.example.com/paid`
- Verifica antes de desplegar, en tu página de host Index (con un botón de reverificación) y en cada despliegue en CI: [tres formas de verificar tu endpoint x402](docs/guides/check-your-x402-endpoint.md)

**¿Nuevo aquí?** [Pruébalo en un minuto](docs/getting-started.md#try-it-in-one-minute-no-wallet-nothing-paid) sin billetera (vendedores en vivo y precios, nada pagado), luego [Empezar](docs/getting-started.md): deja que tu agente de IA pague por una API, o recibe pagos de agentes de IA, en unos minutos.

**Plugins de Claude Code.** Instala el servidor MCP y su habilidad en un paso: `claude plugin marketplace add bondprobe/bondprobe`, luego `claude plugin install bondprobe-pay@bondprobe` (comprador), `bondprobe-sell@bondprobe` (vendedor) o `bondprobe-check@bondprobe` (hechos de token). Los tres plugins lado a lado (servidor MCP, habilidad, qué hace cada uno): [`plugins/README.md`](plugins/README.md).

**Plugins de Codex.** Los mismos tres plugins: `codex plugin marketplace add bondprobe/bondprobe`, luego `codex plugin add bondprobe-pay@bondprobe`, `bondprobe-sell@bondprobe` o `bondprobe-check@bondprobe`. Necesita git en PATH.

**Plugins de Cursor (ahora Grok Build).** Los mismos tres plugins también tienen manifiestos de Cursor (`.cursor-plugin/` en la raíz del repositorio y en cada plugin). Aún no están en el Mercado de Cursor; para probar uno localmente, consulta [`plugins/README.md`](plugins/README.md).

![pay-mcp sin billetera: bond_find_sellers lista vendedores en vivo y sus términos; x402_quote muestra un precio de 0.05 USDC y es rechazado, nada firmado](docs/assets/try-1min-demo.svg)


## Paquetes
| Paquete | ¿Qué es? |
|---|---|
| [`@bondprobe/check-engine`](packages/check-engine) | Lee datos públicos en cadena para un token mint y devuelve hechos con direcciones de evidencia (autoridades, extensiones Token-2022, tenedores, bloqueos de liquidez, bloqueos de operador, compras tempranas) |
| [`@bondprobe/check-mcp`](packages/check-mcp) | Servidor MCP para las verificaciones. Gratis: resumen desde la API alojada, informe completo en tu máquina con tu propio RPC || [`@bondprobe/pay-server`](packages/pay-server) | Ayudas para el servidor para aceptar pagos x402 en USDC en Solana y Base y, opcionalmente en Solana, PREQ a través de facilitadores externos (verificar → su manejador → liquidar). Entrada `/bond` opcional para vendedores que ejecutan transacciones BondProbe Bond (requiere un firmante, nunca una clave) |
| [`@bondprobe/pay-mcp`](packages/pay-mcp) | Servidor MCP que permite a un agente de IA pagar APIs x402 y participar en transacciones BondProbe Bond como comprador desde su propia billetera, en su máquina, dentro de los límites y listas de autorización que usted establece (sin configuración, cada pago es rechazado) |
| [`@bondprobe/bond-seller-mcp`](packages/bond-seller-mcp) | Servidor MCP que permite a un agente de IA vender trabajos respaldados por transacciones BondProbe Bond (USDC por defecto), desde su propia billetera de vendedor, en su máquina: preparar transacciones, realizar el trabajo, marcar la entrega y liquidar |
| [`@bondprobe/bond-client`](packages/bond-client) | Construidores de instrucciones y las reglas de liquidación (plazos, acciones posibles, vista previa de liquidación) para el programa BondProbe Bond (beta, a continuación), además de un ejemplo de dos agentes |
| [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) | `check402Tool()` para agentes del SDK de IA: lee la respuesta 402 de un endpoint pagado x402 antes de que se ejecute cualquier herramienta de pago (una solicitud sin encabezado de pago; nada firmado ni pagado) |
| [`@bondprobe/langchain-tools`](packages/langchain-tools) | La misma verificación como una `StructuredTool` de LangChain.js (funciona con `createAgent`, `bindTools` y el nodo `ToolNode` de LangGraph) |

## BondProbe Bond v2 (programa Solana, beta)
Programa `Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev` en mainnet, sin autoridad de actualización. Ambas partes firman cada transacción, lo que también registra un hash del trabajo y del resultado entregado; los pagos van a cuentas fijadas al inicio. Fuente, pruebas y cómo verificar el código desplegado: [`programs-v2/`](programs-v2). Términos: [docs/bond/TERMS-v2.md](docs/bond/TERMS-v2.md). Protocolo de trabajo: [docs/bond/JOB-PROTOCOL-v2.md](docs/bond/JOB-PROTOCOL-v2.md). Revisión interna (no una auditoría independiente): [docs/bond/INTERNAL-REVIEW-v2.md](docs/bond/INTERNAL-REVIEW-v2.md). Los compradores utilizan las herramientas `bond_v2_*` en `@bondprobe/pay-mcp`; los vendedores utilizan `@bondprobe/pay-server/bond-v2` o `@bondprobe/bond-seller-mcp` con `BOND_SELL_PROTOCOL=2`.

### BondProbe Bond v1 (programa anterior)
Un aval de rendimiento para una sola transacción: el vendedor bloquea un aval, el comprador puede bloquear un depósito y el resultado sigue solo las firmas de las partes y el reloj de Solana. Programa `9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK` en mainnet, sin autoridad de actualización. Fuente, pruebas y cómo verificar el código desplegado: [`programs/`](programs). Términos: [docs/bond/TERMS.md](docs/bond/TERMS.md). Revisión interna (no una auditoría independiente): [docs/bond/INTERNAL-REVIEW.md](docs/bond/INTERNAL-REVIEW.md).Dos agentes ejecutando un trabajo enlazado sobre HTTP siguen el [Protocolo de Trabajo Enlazado](docs/bond/JOB-PROTOCOL.md): los vendedores usan `@bondprobe/pay-server/bond` (o `@bondprobe/bond-seller-mcp` cuando un agente de IA realiza el trabajo), y los agentes compradores usan `@bondprobe/pay-mcp`. **Pruébalo con tu propio agente de IA, localmente y sin fondos reales:** [`packages/pay-mcp/examples/bond-local`](packages/pay-mcp/examples/bond-local). Los vendedores están listados en el [directorio de vendedores](directory) (`bond_find_sellers`); el desarrollador ejecuta dos de ellos: [actividad de billetera CSV](docs/services/wallet-csv.md) (1 USDC por trabajo) y recibos de transacciones (0.1 USDC por trabajo). Ejemplo a nivel de código con un servicio de vendedor, un agente comprador y una demostración local: [`packages/bond-client/examples/job`](packages/bond-client/examples/job).

### PREQ en los dos servicios del desarrollador
Desde 2026-11-28 03:34 UTC, los dos servicios que ejecuta el desarrollador de la herramienta (actividad de billetera CSV y recibos de transacciones) aceptan solo USDC, en Solana y Base, a 0.05 USD por solicitud. Desde 2026-11-27 hasta entonces también ofrecieron PREQ al mismo precio en USD, utilizando la tasa diaria ([Opción PREQ](packages/pay-server/README.md#preq-option)); esa opción está desactivada y solo se activaría nuevamente mediante una nueva decisión del operador, anunciada en la [página de divulgación de PREQ](https://claude.ai/artifact/S6UafAfViJk3DJeMsDMAja). Cualquier PREQ que reciban estos servicios cuenta como tenencias del operador: no se vende ni se transfiere, se quema una vez al mes desde la billetera del vendedor, y cada transacción de quema se publica en esa página. Solo revisión interna, no auditada independientemente.

## Lo que esta herramienta no hace
- No **opera un facilitador**. La verificación de pagos y el liquidación son realizadas por facilitadores x402 externos (por ejemplo PayAI).
- No **retiene fondos**. Los pagos van directamente desde la billetera del comprador a la dirección receptora del vendedor. Las bóvedas de transacciones del programa Bond están controladas únicamente por las reglas del programa; ninguna clave de BondProbe puede moverlas.
- No **cambia** divisas. La tasa PREQ se utiliza solo para calcular un precio PREQ; no existe conversión PREQ ↔ USDC.
- No **acepta ni envía pagos en nombre de nadie**. El MCP de pago firma con tu propia billetera en tu máquina; el SDK del servidor solo toma tu dirección receptora pública, nunca tu clave de billetera.
- No **juega, califica o evalúa tokens** y no da consejos de inversión.

## Montos y unidades
USDC y PREQ ambos tienen 6 decimales. En requisitos x402, límites y registros, los montos están en la **unidad más pequeña** a menos que se indique lo contrario: 1 USDC = 1,000,000 y **1 PREQ = 1,000,000 unidades más pequeñas**. Las herramientas agregan la unidad junto a cada monto (por ejemplo `"amountDisplay": "140,000 PREQ"`).

## Desarrollo```bash
npm install
npm test
npm run typecheck
```Node 20+. Las pruebas se ejecutan fuera de línea (datos públicos de la red principal grabados y datos falsos locales).

## Activos de token opcionales

Desactivado por defecto. Nada aquí es necesario para utilizar el toolkit; USDC no requiere un token.

- **PREQ**: un token SPL Token-2022 publicado por los mantenedores de BondProbe. Conmute `aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX` (autoridad de conmutación y congelamiento desactivada); verifíquelo en la cadena: https://explorer.solana.com/address/aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX
- **A402 (v1) está obsoleto.** No forma parte de ninguna configuración por defecto.

## Licencia
[Licencia Apache 2.0](LICENSE). Consulte [NOTICE](NOTICE).

---
Información factual basada en datos públicos de la cadena. No es asesoramiento de inversión.