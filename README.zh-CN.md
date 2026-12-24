# BondProbe 工具包

[English](README.md) | 简体中文

[![CI](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml)

BondProbe（原名 Agent402）是一个开源工具包，用于调用和提供 x402 付费 API，配套的 Bond v2 程序部署在 Solana 主网（`Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`）。Bond v2 的代码没有升级权限，与本仓库源码的可复现构建一致（Verify build workflow）；它不收取程序费用，默认使用 USDC。其管理员是一个 2-of-3 的 Squads 多签，三把密钥由运营者持有，可暂停新交易（已开交易仍可结算）、分两步移交管理员权限，以及每次以不超过 2 倍或 ½ 的幅度调整各代币限额，调整在 48 小时后生效；它无法转移已锁定资金，也无法更改或中止已开交易。Bond v2 仅经过内部审查，未接受外部审计。

**为 AI 智能体通过 [x402](https://github.com/coinbase/x402) 进行的付款提供买方保护：** 在您的智能体付款前核查卖家的付款请求；在 Solana 上，卖家可锁定保证金，若交易仍处开放状态且卖家未在截止时间加宽限期内在链上标记交付，您的智能体可申领该保证金。程序不评判工作质量；在没有仲裁者的情况下，卖家可提前释放交易，从而退还双方各自的资金。

用于在 Solana 和 Base 上以 USDC 进行 x402 支付的开源工具，在您自己的机器上按您设定的规则运行：让 AI 智能体在限额与白名单内为 API 付费，并为您的 API 收款。在 Solana 上还提供：事实性代币检查，以及作为可选支付方式的 PREQ（一种 Token-2022 代币）。

> 来自公开链上数据的事实信息。不构成投资建议。

Agent402 现已更名为 BondProbe：维护者不变，Solana 程序地址不变（[迁移指南](https://github.com/bondprobe/bondprobe/blob/main/MIGRATING.md)）。
BondProbe 是独立的开源项目，与 `agent402.tools`、Havok Holdings LLC、`@agents402` 或其他名称相近的项目无关。

![30-second demo on Base Sepolia testnet: a seller prices a route with pay-server and checks its own 402; a buyer agent with pay-mcp quotes it within its limits and pays 0.001 test USDC](docs/assets/demo-30s.svg)

*Recorded on Base Sepolia testnet with test USDC; addresses shortened.*


## 在您的智能体付款之前：核查卖家
以买方智能体的方式读取卖家的 x402 付款请求（HTTP 402 应答），无需钱包，也无需付款：

- 在终端或 CI 中：`npx -y @bondprobe/pay-server check https://seller.example.com/paid`
- 使用其他智能体框架而非 MCP？为模型提供付款前核查工具：AI SDK 用 [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools)，LangChain.js 用 [`@bondprobe/langchain-tools`](packages/langchain-tools)。只发一次不带付款头的请求，不签名、不付款。
- 智能体一侧没有 Node？同样的核查也可作为工具包开发者运行的付费 x402 路由：`https://agent402-check402.agent402-ebc.workers.dev/x402/check402?url=<seller URL>`（加 `&discovery=true` 可检查 /openapi.json 与 /.well-known/x402），每次请求 0.01 USD，以 Solana 或 Base 上的 USDC 支付。它只向您给出的 URL 发送一次不带付款头的请求（仅限 https 与公开主机名），返回与 CLI 相同的结果。CLI 仍然免费。
- [BondProbe Index](https://agent402index.com) 每晚以同样方式检查公开目录列出的 GET 端点（一次不带付款头的 GET；端点较多的主机轮流覆盖；POST 端点仅列出、不请求），按主机展示买方智能体能否按标注付款，并提供免费 JSON API（文件列表：`/api/v0/index.json`）。如需将某主机排除，请在本仓库提交 issue。

## 付款之后：卖方保证金（Solana）
对于耗时数分钟到数小时的任务，[BondProbe Bond v2](#bondprobe-bond-v2-solana-program-beta) 允许卖家在交易开启时锁定保证金。若交易仍处开放状态且卖家未在截止时间加宽限期内在链上标记交付，任何人都可以发送结算交易，之后买方可申领自己的押金加卖家保证金；当智能体调用 `bond_v2_settle` 时，买方的 `@bondprobe/pay-mcp` 工具会自动发送结算交易，无需人工介入。程序不评判质量：按时标记交付的卖家可保留保证金，除非仲裁者另有裁决；且在没有仲裁者时，卖家可在标记截止时间前释放交易，从而退还双方各自的资金。在本地主网分叉上重放演示，无需真实资金：[`packages/pay-mcp/examples/bond-v2-demo`](packages/pay-mcp/examples/bond-v2-demo)。仅内部审查，未接受独立审计。

## 让 AI 智能体为 API 付款
[`@bondprobe/pay-mcp`](packages/pay-mcp) 是一个 MCP 服务器，使用您自己的钱包、以 Solana 或 Base 上的 USDC 为 x402 API 付款，且仅在你设定的单笔与每日限额、域名白名单和可信收款人范围内进行。未配置时，所有付款均被拒绝。已验证可正确读取的公开卖家：[Works with](docs/works-with.md)。

## 为您的 API 收款
[`@bondprobe/pay-server`](packages/pay-server) 为您已有的路由加上 x402 价格：返回 402、由 facilitator 验证付款、运行您的处理程序，仅在处理程序成功时结算。支持 Solana、Base 或两者上的 USDC。只需提供您的公开收款地址（可选的收据签名密钥与钱包相互独立）。

- 开始：[卖家指南](docs/getting-started.md#seller-get-paid-by-ai-agents) · [一条付费路由](packages/pay-server/README.md#one-paid-route-with-input-checks-optional) · [接收 Base 上的 USDC](packages/pay-server/README.md#accept-usdc-on-base-optional)
- 以买方智能体的方式检查您自己的 402（无需钱包、不付款）：`npx -y @bondprobe/pay-server check https://your-endpoint.example.com/paid`
- 部署前、在您的 Index 主机页面上（带重新检查按钮），以及每次 CI 部署时检查：[三种检查 x402 端点的方法](docs/guides/check-your-x402-endpoint.md)

**初次使用？**[一分钟内试用](docs/getting-started.md#try-it-in-one-minute-no-wallet-nothing-paid)（无需钱包，查看真实卖家与价格，不付款），然后阅读[快速开始](docs/getting-started.md)：几分钟内让 AI 智能体为 API 付款，或向 AI 智能体收款。

**Claude Code 插件。** 一步安装 MCP 服务器及其技能：`claude plugin marketplace add bondprobe/bondprobe`，然后 `claude plugin install bondprobe-pay@bondprobe`（买方）、`bondprobe-sell@bondprobe`（卖方）或 `bondprobe-check@bondprobe`（代币事实）。三个插件并列说明（MCP 服务器、技能、各自作用）：[`plugins/README.md`](plugins/README.md)。

**Codex 插件。** 同样的三个插件：`codex plugin marketplace add bondprobe/bondprobe`，然后 `codex plugin add bondprobe-pay@bondprobe`、`bondprobe-sell@bondprobe` 或 `bondprobe-check@bondprobe`。需要 PATH 中有 git。

**Cursor（现 Grok Build）插件。** 同样的三个插件也提供 Cursor 清单（仓库根目录与各插件内的 `.cursor-plugin/`）。它们尚未上架 Cursor Marketplace；本地试用见 [`plugins/README.md`](plugins/README.md)。

![pay-mcp with no wallet: bond_find_sellers lists live sellers and their terms; x402_quote shows a 0.05 USDC price and is refused, nothing signed](docs/assets/try-1min-demo.svg)


## 软件包
| 软件包 | 说明 |
|---|---|
| [`@bondprobe/check-engine`](packages/check-engine) | 读取代币 mint 的公开链上数据，返回附带证据地址的事实（权限、Token-2022 扩展、持有人、流动性锁定、运营者锁定、早期买入） |
| [`@bondprobe/check-mcp`](packages/check-mcp) | 检查功能的 MCP 服务器。免费：托管 API 提供摘要；在您自己的机器上用自有 RPC 获取完整报告 |
| [`@bondprobe/pay-server`](packages/pay-server) | 服务端辅助库，用于在 Solana 和 Base 上接收 USDC 的 x402 付款，并可在 Solana 上通过外部 facilitator 接收 PREQ（验证 → 您的处理程序 → 结算）。可选 `/bond` 入口，供运行 BondProbe Bond 交易的卖家使用（接收签名者，不接收密钥） |
| [`@bondprobe/pay-mcp`](packages/pay-mcp) | MCP 服务器，让 AI 智能体在您自己的机器上用自有钱包、在您设定的限额与白名单内为 x402 API 付款，并以买方身份参与 BondProbe Bond 交易（未配置时，所有付款均被拒绝） |
| [`@bondprobe/bond-seller-mcp`](packages/bond-seller-mcp) | MCP 服务器，让 AI 智能体在您自己的机器上用自有卖家钱包提供由 BondProbe Bond 交易担保的任务（默认 USDC）：准备交易、完成工作、标记交付、结算 |
| [`@bondprobe/bond-client`](packages/bond-client) | BondProbe Bond 程序（beta，见下）的指令构造器与结算规则（截止时间、可执行动作、结算预览），另附双智能体示例 |
| [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) | 供 AI SDK 智能体使用的 `check402Tool()`：在任何付款工具运行前读取 x402 付费端点的 402 应答（一次不带付款头的请求；不签名、不付款） |
| [`@bondprobe/langchain-tools`](packages/langchain-tools) | 同样的检查，封装为 LangChain.js `StructuredTool`（兼容 `createAgent`、`bindTools` 与 LangGraph `ToolNode`） |

## BondProbe Bond v2（Solana 程序，beta）
主网程序 `Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`，无升级权限。双方对每笔交易签名，交易同时记录任务与交付结果的哈希；付款发往开交易时固定的账户。源码、测试与部署代码核验方式：[`programs-v2/`](programs-v2)。条款：[docs/bond/TERMS-v2.md](docs/bond/TERMS-v2.md)。任务协议：[docs/bond/JOB-PROTOCOL-v2.md](docs/bond/JOB-PROTOCOL-v2.md)。内部审查（非独立审计）：[docs/bond/INTERNAL-REVIEW-v2.md](docs/bond/INTERNAL-REVIEW-v2.md)。买方使用 `@bondprobe/pay-mcp` 中的 `bond_v2_*` 工具；卖方使用 `@bondprobe/pay-server/bond-v2` 或 `@bondprobe/bond-seller-mcp` 并设置 `BOND_SELL_PROTOCOL=2`。

### BondProbe Bond v1（早期程序）
单笔交易的履约保证金：卖家锁定保证金，买方可锁定押金，结果仅由双方签名与 Solana 时钟决定。主网程序 `9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK`，无升级权限。源码、测试与部署代码核验方式：[`programs/`](programs)。条款：[docs/bond/TERMS.md](docs/bond/TERMS.md)。内部审查（非独立审计）：[docs/bond/INTERNAL-REVIEW.md](docs/bond/INTERNAL-REVIEW.md)。

两个通过 HTTP 执行保证金任务的智能体遵循 [Bond Job Protocol](docs/bond/JOB-PROTOCOL.md)：卖家使用 `@bondprobe/pay-server/bond`（由 AI 智能体执行工作时用 `@bondprobe/bond-seller-mcp`），买方智能体使用 `@bondprobe/pay-mcp`。**用您自己的 AI 智能体在本地试用，无需真实资金：** [`packages/pay-mcp/examples/bond-local`](packages/pay-mcp/examples/bond-local)。卖家列于[卖家目录](directory)（`bond_find_sellers`）；开发者运行其中两个：[钱包活动 CSV](docs/services/wallet-csv.md)（每任务 1 USDC）与交易回执（每任务 0.1 USDC）。包含卖家服务、买方智能体与本地演示的代码级示例：[`packages/bond-client/examples/job`](packages/bond-client/examples/job)。

### 开发者两项服务上的 PREQ
自 2026-11-28 03:34 UTC 起，工具包开发者运行的两项服务（钱包活动 CSV 与交易回执）在 Solana 和 Base 上仅接受 USDC，价格为每次请求 0.05 USD。从 2026-11-27 至该时刻，它们也以相同美元价格提供 PREQ，按每日汇率结算（[PREQ 选项](packages/pay-server/README.md#preq-option)）；该选项已关闭，只有运营者作出新决定才会重新开启，并在 [PREQ 披露页](https://claude.ai/artifact/S6UafAfViJk3DJeMsDMAja)公告。这些服务收到的任何 PREQ 均计为运营者持有：不出售、不转让，每月从卖家钱包销毁一次，每笔销毁交易均发布在该页面上。仅内部审查，未接受独立审计。

## 本工具包不做什么
- **不运营 facilitator。** 付款验证与结算由外部 x402 facilitator 完成（例如 PayAI）。
- **不托管资金。** 付款从买方钱包直接转到卖家收款地址。Bond 程序的交易金库仅由程序规则控制；没有任何 BondProbe 密钥可以移动它们。
- **不做货币兑换。** PREQ 汇率仅用于计算 PREQ 价格；不进行 PREQ ↔ USDC 转换。
- **不代任何人收付款。** 付款 MCP 在您的机器上用您自己的钱包签名；服务端 SDK 只接收您的公开收款地址，绝不接收钱包密钥。
- **不对代币做评判、打分或评级**，也不提供投资建议。

## 金额与单位
USDC 与 PREQ 均为 6 位小数。在 x402 要求、限额与日志中，除非另有标注，金额均为**最小单位**：1 USDC = 1,000,000，**1 PREQ = 1,000,000 最小单位**。工具输出会在每个金额旁标注单位（例如 `"amountDisplay": "140,000 PREQ"`）。

## 开发
```bash
npm install
npm test
npm run typecheck
```
Node 20+。测试离线运行（录制的公开主网数据与本地桩）。

## 可选代币资产

默认关闭。使用本工具包不需要以下任何内容；USDC 不需要代币文件。

- **PREQ**：由 BondProbe 维护者发布的 SPL Token-2022 代币。Mint `aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX`（mint 与 freeze 权限已关闭）；链上查验：https://explorer.solana.com/address/aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX
- **A402 (v1) 已弃用。** 不属于任何默认配置。

## 许可
[Apache License 2.0](LICENSE)。参见 [NOTICE](NOTICE)。

---
来自公开链上数据的事实信息。不构成投资建议。
