# BondProbe 工具包

[English](README.md) | 简体中文

[![CI](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml)

BondProbe（原名 Agent402）是一套用于调用和提供 x402 付费 API 的开源工具包，包含部署在 Solana 主网的 Bond v2 程序（`Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`）。Bond v2 的代码没有升级权限，且与本仓库源码的可复现构建一致（见 Verify build 工作流）；它不收取程序费用，默认使用 USDC。其管理员是一个 2-of-3 Squads 多签（三个密钥均由运营方持有），可以暂停新交易（已开启的交易仍可结算）、分两步移交管理员权限，并将每种代币的限额每次至多调整为原来的 2 倍或 ½，48 小时后生效；它不能动用锁定的资金，也不能更改或叫停已开启的交易。Bond v2 仅经过内部审查，未接受外部审计。

**面向 [x402](https://github.com/coinbase/x402) 的 AI 智能体付款买家保护：**在智能体付款前先检查卖家的付款请求；在 Solana 上，还可以让卖家锁定一笔保证金——如果交易在截止时间加宽限期后仍未关闭、且卖家未在链上标记交付，智能体可在结算后申领这笔保证金。程序不评判工作质量；没有仲裁方时，卖家可以在此之前释放交易，双方各自拿回自己的钱。

这套开源工具用于在 Solana 和 Base 上以 USDC 进行 x402 付款，在你自己的机器上、按你设定的规则运行：让你的 AI 智能体在限额和白名单内为 API 付款，也为你的 API 收款。Solana 上还提供：事实性的代币检查，以及 PREQ（一种 Token-2022 代币）作为可选付款方式。

> 基于公开链上数据的事实信息。不构成投资建议。

Agent402 现已更名为 BondProbe：维护者不变，Solana 程序地址不变（[迁移指南](https://github.com/bondprobe/bondprobe/blob/main/MIGRATING.md)）。
BondProbe 是一个独立的开源项目，与 `agent402.tools`、Havok Holdings LLC、`@agents402` 或其他名称相近的项目无关。

![Base Sepolia 测试网 30 秒演示：卖家用 pay-server 为一条路由定价并检查自己的 402；买家智能体用 pay-mcp 在限额内询价并支付 0.001 测试 USDC](docs/assets/demo-30s.svg)

*在 Base Sepolia 测试网上以测试 USDC 录制；地址已缩写。*

## 智能体付款前：先检查卖家
像买家智能体那样读取卖家的 x402 付款请求（HTTP 402 响应），无需钱包、无需付款：

- 在终端或 CI 中：`npx -y @bondprobe/pay-server check https://seller.example.com/paid`
- 使用智能体框架而非 MCP？给模型一个付款前检查工具：AI SDK 用 [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools)，LangChain.js 用 [`@bondprobe/langchain-tools`](packages/langchain-tools)。只发送一次不带付款头的请求，不签名、不付款。
- 智能体一侧没有 Node？同样的检查也有一个由工具包开发者运行的付费 x402 路由：`https://agent402-check402.agent402-ebc.workers.dev/x402/check402?url=<seller URL>`（加上 `&discovery=true` 可查 /openapi.json 和 /.well-known/x402），每次请求 0.01 USD，以 Solana 或 Base 上的 USDC 支付。它向你给出的 URL 发送一次不带付款头的请求（仅限 https 和公开主机名），返回与 CLI 相同的检查结果。CLI 保持免费。
- [BondProbe Index](https://agent402index.com) 每晚以同样方式检查公开目录中列出的 GET 端点（一次不带付款头的 GET；端点多的主机轮换覆盖；POST 端点只列出、不请求），按主机展示买家智能体能否按其标示方式付款，并提供免费 JSON API（文件列表：`/api/v0/index.json`）。如需将某个主机排除在外，请在此仓库开 issue。

## 付款之后：卖家保证金（Solana）
对于耗时数分钟到数小时的任务，[BondProbe Bond v2](#bondprobe-bond-v2solana-程序beta版) 允许卖家在交易开启时锁定一笔保证金。如果交易在截止时间加宽限期后仍未关闭、且卖家未在链上标记交付，任何人都可以发送结算交易，之后买家可以申领其押金加卖家的保证金；买家的 `@bondprobe/pay-mcp` 工具会在智能体调用 `bond_v2_settle` 时无需人工步骤地发送结算交易。程序不评判质量：卖家若按时标记交付即可保留保证金，除非仲裁方另有裁定；没有仲裁方时，卖家可以在标记截止时间前释放交易，双方各自拿回自己的钱。可以在本地主网分叉上重放全过程，无需真实资金：[`packages/pay-mcp/examples/bond-v2-demo`](packages/pay-mcp/examples/bond-v2-demo)。仅内部审查，未经独立审计。

## 让你的 AI 智能体为 API 付款
[`@bondprobe/pay-mcp`](packages/pay-mcp) 是一个 MCP 服务器，从你自己的钱包以 Solana 或 Base 上的 USDC 为 x402 API 付款，仅在你设定的单笔与每日限额、域名白名单和可信收款方范围内进行。没有任何配置时，所有付款都会被拒绝。它能正确读取的公开卖家见：[Works with](docs/works-with.md)。

## 为你的 API 收款
[`@bondprobe/pay-server`](packages/pay-server) 为你已在运行的路由标上 x402 价格：它先以 402 响应，让 facilitator 验证付款，再运行你的处理函数，且仅在处理函数成功时结算。支持 Solana、Base 上的 USDC，或两者兼用。它只接收你的公开收款地址（可选的收据签名密钥与你的钱包相互独立）。

- 入门：[卖家指南](docs/getting-started.md#seller-get-paid-by-ai-agents) · [一条带输入检查的付费路由](packages/pay-server/README.md#one-paid-route-with-input-checks-optional) · [接受 Base 上的 USDC](packages/pay-server/README.md#accept-usdc-on-base-optional)
- 像买家智能体那样检查你自己的 402（无需钱包、不付款）：`npx -y @bondprobe/pay-server check https://your-endpoint.example.com/paid`
- 部署前在 Index 主机页检查（带重新检查按钮），并在每次部署时在 CI 中检查：[检查 x402 端点的三种方式](docs/guides/check-your-x402-endpoint.md)

**第一次来？**先[在一分钟内试用](docs/getting-started.md#try-it-in-one-minute-no-wallet-nothing-paid)，无需钱包（真实卖家与价格，不付款），然后看[入门指南](docs/getting-started.md)：几分钟内让你的 AI 智能体为 API 付款，或为 API 收款。

**Claude Code 插件。**一步安装 MCP 服务器及其技能：`claude plugin marketplace add bondprobe/bondprobe`，然后 `claude plugin install bondprobe-pay@bondprobe`（买家）、`bondprobe-sell@bondprobe`（卖家）或 `bondprobe-check@bondprobe`（代币事实）。三个插件并排对比（MCP 服务器、技能、各自用途）：[`plugins/README.md`](plugins/README.md)。

**Codex 插件。**同样的三个插件：`codex plugin marketplace add bondprobe/bondprobe`，然后 `codex plugin add bondprobe-pay@bondprobe`、`bondprobe-sell@bondprobe` 或 `bondprobe-check@bondprobe`。需要 PATH 中有 git。

**Cursor（现为 Grok Build）插件。**同样的三个插件也有 Cursor 清单（仓库根目录和每个插件中的 `.cursor-plugin/`）。它们尚未上架 Cursor Marketplace；本地试用方法见 [`plugins/README.md`](plugins/README.md)。

![无钱包的 pay-mcp：bond_find_sellers 列出在售卖家及其条款；x402_quote 显示 0.05 USDC 价格并被拒绝，未签名](docs/assets/try-1min-demo.svg)

## 软件包
| 软件包 | 用途 |
|---|---|
| [`@bondprobe/check-engine`](packages/check-engine) | 读取某个代币 mint 的公开链上数据，返回带证据地址的事实（权限、Token-2022 扩展、持有者、流动性锁、运营方锁、早期买入） |
| [`@bondprobe/check-mcp`](packages/check-mcp) | 上述检查的 MCP 服务器。免费：摘要来自托管 API，完整报告在你自己的机器上用你自己的 RPC 生成 |
| [`@bondprobe/pay-server`](packages/pay-server) | 在 Solana 和 Base 上接受 x402 USDC 付款的服务器辅助工具，并可选在 Solana 上通过外部 facilitator 接受 PREQ（验证 → 你的处理函数 → 结算）。可选的 `/bond` 入口供运行 BondProbe Bond 交易的卖家使用（接收签名器，绝不接收密钥） |
| [`@bondprobe/pay-mcp`](packages/pay-mcp) | MCP 服务器，让 AI 智能体从你自己的钱包、在你自己的机器上、在你设定的限额和白名单内为 x402 API 付款并作为买家参与 BondProbe Bond 交易（没有任何配置时，所有付款都会被拒绝） |
| [`@bondprobe/bond-seller-mcp`](packages/bond-seller-mcp) | MCP 服务器，让 AI 智能体从你自己的卖家钱包、在你自己的机器上出售由 BondProbe Bond 交易担保的任务（默认 USDC）：准备交易、完成工作、标记交付、结算 |
| [`@bondprobe/bond-client`](packages/bond-client) | BondProbe Bond 程序（beta 版，见下）的指令构建器与结算规则（截止时间、可能的操作、结算预览），以及一个双智能体示例 |
| [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) | 面向 AI SDK 智能体的 `check402Tool()`：在任何付款工具运行前读取 x402 付费端点的 402 响应（一次不带付款头的请求；不签名、不付款） |
| [`@bondprobe/langchain-tools`](packages/langchain-tools) | 同样的检查，做成 LangChain.js 的 `StructuredTool`（可与 `createAgent`、`bindTools` 和 LangGraph `ToolNode` 配合） |

## BondProbe Bond v2（Solana 程序，beta 版）
主网程序 `Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`，没有升级权限。双方共同签署每笔交易，交易同时记录任务与交付结果的哈希；付款发往开启时固定的账户。源码、测试与如何核对已部署代码：[`programs-v2/`](programs-v2)。条款：[docs/bond/TERMS-v2.md](docs/bond/TERMS-v2.md)。任务协议：[docs/bond/JOB-PROTOCOL-v2.md](docs/bond/JOB-PROTOCOL-v2.md)。内部审查（非独立审计）：[docs/bond/INTERNAL-REVIEW-v2.md](docs/bond/INTERNAL-REVIEW-v2.md)。买家使用 `@bondprobe/pay-mcp` 中的 `bond_v2_*` 工具；卖家使用 `@bondprobe/pay-server/bond-v2` 或带 `BOND_SELL_PROTOCOL=2` 的 `@bondprobe/bond-seller-mcp`。

### BondProbe Bond v1（早期程序）
针对单笔交易的履约保证金：卖家锁定一笔保证金，买家可锁定一笔押金，结果仅由双方签名与 Solana 时钟决定。主网程序 `9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK`，没有升级权限。源码、测试与如何核对已部署代码：[`programs/`](programs)。条款：[docs/bond/TERMS.md](docs/bond/TERMS.md)。内部审查（非独立审计）：[docs/bond/INTERNAL-REVIEW.md](docs/bond/INTERNAL-REVIEW.md)。

两个智能体通过 HTTP 运行一笔有保证金的任务时遵循 [Bond 任务协议](docs/bond/JOB-PROTOCOL.md)：卖家使用 `@bondprobe/pay-server/bond`（或在 AI 智能体做工时使用 `@bondprobe/bond-seller-mcp`），买家智能体使用 `@bondprobe/pay-mcp`。**用你自己的 AI 智能体在本地试用，无需真实资金：**[`packages/pay-mcp/examples/bond-local`](packages/pay-mcp/examples/bond-local)。卖家列在[卖家目录](directory)中（`bond_find_sellers`）；开发者运行其中两个：[钱包活动 CSV](docs/services/wallet-csv.md)（每项任务 1 USDC）和交易收据（每项任务 0.1 USDC）。带卖家服务、买家智能体和本地演示的代码级示例：[`packages/bond-client/examples/job`](packages/bond-client/examples/job)。

### 开发者两个服务上的 PREQ
自 2026-11-28 03:34 UTC 起，工具包开发者运行的两个服务（钱包活动 CSV 和交易收据）仅接受 USDC，在 Solana 和 Base 上，每次请求 0.05 USD。在此之前的 2026-11-27 起，它们也以相同的 USD 价格提供 PREQ 选项，使用每日汇率（[PREQ 选项](packages/pay-server/README.md#preq-option)）；该选项已关闭，只有在运营方作出新决定并在 [PREQ 披露页](https://claude.ai/artifact/S6UafAfViJk3DJeMsDMAja)公布后才会重新开启。这两个服务收到的任何 PREQ 都计为运营方持有：不出售、不转让，每月从卖家钱包销毁一次，每笔销毁交易都会在该页公布。仅内部审查，未经独立审计。

## 本工具包不做什么
- **不运营 facilitator。**付款验证与结算由外部 x402 facilitator 完成（例如 PayAI）。
- **不托管资金。**付款从买家钱包直接发往卖家的收款地址。Bond 程序的交易金库仅由程序规则控制；没有任何 BondProbe 密钥能动用它们。
- **不兑换货币。**PREQ 汇率仅用于计算 PREQ 价格；不存在 PREQ ↔ USDC 兑换。
- **不代任何人接受或发送付款。**付款 MCP 在你的机器上用你自己的钱包签名；服务器 SDK 只接收你的公开收款地址，绝不接收你的钱包密钥。
- **不对代币评判、打分或评级**，也不提供投资建议。

## 金额与单位
USDC 和 PREQ 均为 6 位小数。在 x402 要求、限额和日志中，金额以**最小单位**计，除非另有标注：1 USDC = 1,000,000，**1 PREQ = 1,000,000 个最小单位**。工具输出会在每个金额旁标注单位（例如 `"amountDisplay": "140,000 PREQ"`）。

## 开发
```bash
npm install
npm test
npm run typecheck
```
需要 Node 20+。测试离线运行（录制的公开主网数据与本地模拟）。

## 可选代币资产

默认关闭。使用本工具包不需要这里的任何东西；USDC 不需要代币。

- **PREQ**：由 BondProbe 维护者发布的 SPL Token-2022 代币。Mint `aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX`（mint 与 freeze 权限已关闭）；在链上核对：https://explorer.solana.com/address/aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX
- **A402 (v1) 已弃用。**它不属于任何默认配置。

## 许可证
[Apache License 2.0](LICENSE)。见 [NOTICE](NOTICE)。

---
基于公开链上数据的事实信息。不构成投资建议。
