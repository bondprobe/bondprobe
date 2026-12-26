# Bộ công cụ BondProbe

[![CI](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml)

BondProbe (trước đây là Agent402) là bộ công cụ mã nguồn mở để gọi và cung cấp các API trả phí x402, với chương trình Bond v2 trên Solana mainnet (`Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`). Mã của Bond v2 không có thẩm quyền nâng cấp và khớp với bản dựng tái lập được của mã nguồn trong kho này (quy trình Verify build); chương trình không thu phí và sử dụng USDC theo mặc định. Quản trị viên của nó, một ví đa chữ ký Squads 2-of-3 do người vận hành giữ ba khóa, có thể tạm dừng các giao dịch mới (các giao dịch đang mở vẫn được quyết toán), bàn giao quyền quản trị theo hai bước, và thay đổi giới hạn của từng token tối đa gấp 2 lần hoặc ½ mỗi lần, có hiệu lực sau 48 giờ; nó không thể di chuyển tiền đã khóa hay thay đổi hoặc dừng các giao dịch đang mở. Bond v2 mới chỉ được rà soát nội bộ và chưa được kiểm toán bên ngoài.

**Bảo vệ người mua cho các khoản thanh toán của tác nhân AI qua [x402](https://github.com/coinbase/x402):** kiểm tra yêu cầu thanh toán của người bán trước khi tác nhân của bạn trả tiền, và trên Solana, cho phép người bán khóa một khoản ký quỹ (bond) mà tác nhân của bạn có thể yêu cầu sau khi quyết toán nếu giao dịch vẫn còn mở và người bán không đánh dấu giao hàng trên chuỗi trước thời hạn cộng thêm thời gian ân hạn. Chương trình không phán xét công việc, và nếu không có trọng tài, người bán có thể giải phóng giao dịch trước thời hạn đó, trả lại tiền của mỗi bên.

Các công cụ mã nguồn mở cho thanh toán x402 bằng USDC trên Solana và Base, chạy trên máy của bạn theo các quy tắc bạn đặt ra: cho phép tác nhân AI của bạn trả tiền cho API trong hạn mức và danh sách cho phép, và nhận thanh toán cho API của bạn. Ngoài ra trên Solana: kiểm tra token dựa trên dữ liệu thực tế, và PREQ (một token Token-2022) như một lựa chọn thanh toán.

> Thông tin thực tế từ dữ liệu công khai trên chuỗi. Không phải lời khuyên đầu tư.

Agent402 giờ là BondProbe: cùng đội ngũ bảo trì, cùng địa chỉ chương trình Solana ([hướng dẫn chuyển đổi](https://github.com/bondprobe/bondprobe/blob/main/MIGRATING.md)).
BondProbe là một dự án mã nguồn mở độc lập, không liên kết với `agent402.tools`, Havok Holdings LLC, `@agents402` hay các dự án khác có tên tương tự.

![Bản demo 30 giây trên mạng thử nghiệm Base Sepolia: người bán định giá một tuyến bằng pay-server và tự kiểm tra 402 của mình; tác nhân người mua dùng pay-mcp báo giá trong hạn mức và trả 0,001 USDC thử nghiệm](docs/assets/demo-30s.svg)

*Ghi trên mạng thử nghiệm Base Sepolia bằng USDC thử nghiệm; địa chỉ đã được rút gọn.*


## Trước khi tác nhân của bạn trả tiền: kiểm tra người bán
Đọc yêu cầu thanh toán x402 của người bán (câu trả lời HTTP 402) theo cách tác nhân người mua làm, không cần ví và không trả tiền:

- Từ terminal hoặc CI: `npx -y @bondprobe/pay-server check https://seller.example.com/paid`
- Dùng một framework tác nhân thay vì MCP? Cung cấp cho mô hình một công cụ kiểm tra trước khi trả tiền: [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) cho AI SDK và [`@bondprobe/langchain-tools`](packages/langchain-tools) cho LangChain.js. Một yêu cầu không có header thanh toán, không ký và không trả tiền.
- Không có Node ở phía tác nhân? Cùng phép kiểm tra đó cũng là một tuyến x402 trả phí do nhà phát triển bộ công cụ vận hành: `https://agent402-check402.agent402-ebc.workers.dev/x402/check402?url=<seller URL>` (thêm `&discovery=true` cho /openapi.json và /.well-known/x402), 0,01 USD mỗi yêu cầu bằng USDC trên Solana hoặc Base. Nó gửi một yêu cầu không có header thanh toán tới URL bạn cung cấp (chỉ https và tên máy chủ công khai) và trả về cùng kết quả như CLI. CLI vẫn miễn phí.
- [BondProbe Index](https://agent402index.com) kiểm tra các endpoint GET được liệt kê trong các danh mục công khai theo cùng cách mỗi đêm (một GET không có header thanh toán; các máy chủ có nhiều endpoint được xoay vòng; endpoint POST được liệt kê nhưng không gọi) và hiển thị theo từng máy chủ liệu tác nhân người mua có thể trả tiền đúng như quảng cáo hay không, kèm một JSON API miễn phí (danh sách tệp: `/api/v0/index.json`). Để một máy chủ được bỏ ra ngoài, hãy mở một issue tại đây.

## Sau khi trả tiền: ký quỹ người bán (Solana)
Với một công việc kéo dài vài phút đến vài giờ, [BondProbe Bond v2](#bondprobe-bond-v2-solana-program-beta) cho phép người bán khóa một khoản ký quỹ khi giao dịch mở. Nếu giao dịch vẫn còn mở và người bán không đánh dấu giao hàng trên chuỗi trước thời hạn cộng thêm thời gian ân hạn, bất kỳ ai cũng có thể gửi giao dịch quyết toán; sau đó người mua có thể yêu cầu khoản đặt cọc của mình cộng với khoản ký quỹ của người bán. Các công cụ `@bondprobe/pay-mcp` của người mua gửi giao dịch quyết toán mà không cần bước thủ công khi tác nhân gọi `bond_v2_settle`. Chương trình không đánh giá chất lượng: người bán đánh dấu giao hàng đúng hạn sẽ giữ được khoản ký quỹ trừ khi trọng tài quyết định khác, và nếu không có trọng tài, người bán có thể giải phóng giao dịch trước thời hạn đánh dấu, trả lại tiền của mỗi bên. Chạy lại trên một fork mainnet cục bộ, không cần tiền thực: [`packages/pay-mcp/examples/bond-v2-demo`](packages/pay-mcp/examples/bond-v2-demo). Chỉ rà soát nội bộ, chưa được kiểm toán độc lập.

## Cho phép tác nhân AI của bạn trả tiền cho API
[`@bondprobe/pay-mcp`](packages/pay-mcp) là một máy chủ MCP trả tiền cho các API x402 từ ví của chính bạn, bằng USDC trên Solana hoặc Base, chỉ trong giới hạn mỗi lần trả và hằng ngày, danh sách miền cho phép và người nhận tin cậy do bạn đặt. Không cấu hình gì thì mọi khoản thanh toán đều bị từ chối. Những người bán công khai mà nó đọc đúng: [Works with](docs/works-with.md).

## Nhận tiền cho API của bạn
[`@bondprobe/pay-server`](packages/pay-server) đặt một mức giá x402 lên tuyến bạn đang chạy: nó trả lời bằng 402, nhờ một facilitator xác minh thanh toán, chạy handler của bạn, và chỉ quyết toán nếu handler thành công. USDC trên Solana, Base hoặc cả hai. Nó chỉ lấy địa chỉ nhận công khai của bạn (khóa ký biên lai tùy chọn tách biệt với ví của bạn).

- Bắt đầu: [Hướng dẫn người bán](docs/getting-started.md#seller-get-paid-by-ai-agents) · [một tuyến trả phí](packages/pay-server/README.md#one-paid-route-with-input-checks-optional) · [nhận USDC trên Base](packages/pay-server/README.md#accept-usdc-on-base-optional)
- Tự kiểm tra 402 của bạn theo cách tác nhân người mua đọc nó (không ví, không trả tiền): `npx -y @bondprobe/pay-server check https://your-endpoint.example.com/paid`
- Kiểm tra trước khi triển khai, trên trang máy chủ Index của bạn (có nút kiểm tra lại), và trong mọi lần triển khai trên CI: [ba cách kiểm tra endpoint x402 của bạn](docs/guides/check-your-x402-endpoint.md)

**Mới ở đây?** [Thử trong một phút](docs/getting-started.md#try-it-in-one-minute-no-wallet-nothing-paid) không cần ví (người bán và giá trực tiếp, không trả tiền), rồi [Bắt đầu](docs/getting-started.md): cho tác nhân AI của bạn trả tiền cho một API, hoặc để tác nhân AI trả tiền cho bạn, chỉ trong vài phút.

**Plugin Claude Code.** Cài máy chủ MCP và kỹ năng của nó trong một bước: `claude plugin marketplace add bondprobe/bondprobe`, rồi `claude plugin install bondprobe-pay@bondprobe` (người mua), `bondprobe-sell@bondprobe` (người bán) hoặc `bondprobe-check@bondprobe` (dữ liệu token). Ba plugin cạnh nhau (máy chủ MCP, kỹ năng, mỗi thứ làm gì): [`plugins/README.md`](plugins/README.md).

**Plugin Codex.** Cũng ba plugin đó: `codex plugin marketplace add bondprobe/bondprobe`, rồi `codex plugin add bondprobe-pay@bondprobe`, `bondprobe-sell@bondprobe` hoặc `bondprobe-check@bondprobe`. Cần git trong PATH.

**Plugin Cursor (giờ là Grok Build).** Ba plugin đó cũng có manifest Cursor (`.cursor-plugin/` ở gốc kho và trong từng plugin). Chúng chưa có trên Cursor Marketplace; để thử cục bộ, xem [`plugins/README.md`](plugins/README.md).

![pay-mcp không cần ví: bond_find_sellers liệt kê người bán trực tiếp và điều khoản của họ; x402_quote hiển thị giá 0,05 USDC và bị từ chối, không ký gì](docs/assets/try-1min-demo.svg)


## Các gói
| Gói | Đó là gì |
|---|---|
| [`@bondprobe/check-engine`](packages/check-engine) | Đọc dữ liệu công khai trên chuỗi cho một token mint và trả về thông tin thực tế kèm địa chỉ bằng chứng (cơ quan quản lý, phần mở rộng Token-2022, người nắm giữ, khóa thanh khoản, khóa người vận hành, mua sớm) |
| [`@bondprobe/check-mcp`](packages/check-mcp) | Máy chủ MCP cho các phép kiểm tra. Miễn phí: bản tóm tắt từ API được lưu trữ, báo cáo đầy đủ trên máy bạn với RPC của riêng bạn |
| [`@bondprobe/pay-server`](packages/pay-server) | Trợ giúp máy chủ để nhận thanh toán x402 bằng USDC trên Solana và Base và, tùy chọn trên Solana, PREQ thông qua các facilitator bên ngoài (xác minh → handler của bạn → quyết toán). Mục `/bond` tùy chọn cho người bán chạy giao dịch BondProbe Bond (nhận một signer, không bao giờ nhận khóa) |
| [`@bondprobe/pay-mcp`](packages/pay-mcp) | Máy chủ MCP cho phép tác nhân AI trả tiền cho API x402 và tham gia giao dịch BondProbe Bond với tư cách người mua, từ ví của bạn, trên máy bạn, trong hạn mức và danh sách cho phép bạn đặt (không cấu hình gì thì mọi khoản thanh toán bị từ chối) |
| [`@bondprobe/bond-seller-mcp`](packages/bond-seller-mcp) | Máy chủ MCP cho phép tác nhân AI bán các công việc có bảo đảm bằng giao dịch BondProbe Bond (mặc định bằng USDC), từ ví người bán của bạn, trên máy bạn: chuẩn bị giao dịch, làm việc, đánh dấu giao hàng, quyết toán |
| [`@bondprobe/bond-client`](packages/bond-client) | Các hàm dựng lệnh (instruction) và quy tắc quyết toán (thời hạn, hành động khả dĩ, xem trước quyết toán) cho chương trình BondProbe Bond (beta, bên dưới), kèm một ví dụ hai tác nhân |
| [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) | `check402Tool()` cho tác nhân AI SDK: đọc câu trả lời 402 của một endpoint trả phí x402 trước khi bất kỳ công cụ trả tiền nào chạy (một yêu cầu không có header thanh toán; không ký và không trả tiền) |
| [`@bondprobe/langchain-tools`](packages/langchain-tools) | Cùng phép kiểm tra đó dưới dạng `StructuredTool` của LangChain.js (hoạt động với `createAgent`, `bindTools` và LangGraph `ToolNode`) |

## BondProbe Bond v2 (chương trình Solana, beta)
Chương trình `Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev` trên mainnet, không có thẩm quyền nâng cấp. Cả hai bên cùng ký mỗi giao dịch, đồng thời ghi lại hash của công việc và kết quả giao hàng; tiền thanh toán đi tới các tài khoản được cố định khi mở giao dịch. Mã nguồn, bài kiểm thử và cách kiểm tra mã đã triển khai: [`programs-v2/`](programs-v2). Điều khoản: [docs/bond/TERMS-v2.md](docs/bond/TERMS-v2.md). Giao thức công việc: [docs/bond/JOB-PROTOCOL-v2.md](docs/bond/JOB-PROTOCOL-v2.md). Rà soát nội bộ (không phải kiểm toán độc lập): [docs/bond/INTERNAL-REVIEW-v2.md](docs/bond/INTERNAL-REVIEW-v2.md). Người mua dùng các công cụ `bond_v2_*` trong `@bondprobe/pay-mcp`; người bán dùng `@bondprobe/pay-server/bond-v2` hoặc `@bondprobe/bond-seller-mcp` với `BOND_SELL_PROTOCOL=2`.

### BondProbe Bond v1 (chương trình trước đây)
Một khoản ký quỹ bảo đảm cho một giao dịch: người bán khóa một khoản ký quỹ, người mua có thể khóa một khoản đặt cọc, và kết quả chỉ tuân theo chữ ký của các bên và đồng hồ Solana. Chương trình `9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK` trên mainnet, không có thẩm quyền nâng cấp. Mã nguồn, bài kiểm thử và cách kiểm tra mã đã triển khai: [`programs/`](programs). Điều khoản: [docs/bond/TERMS.md](docs/bond/TERMS.md). Rà soát nội bộ (không phải kiểm toán độc lập): [docs/bond/INTERNAL-REVIEW.md](docs/bond/INTERNAL-REVIEW.md).

Hai tác nhân chạy một công việc có bảo đảm qua HTTP tuân theo [Bond Job Protocol](docs/bond/JOB-PROTOCOL.md): người bán dùng `@bondprobe/pay-server/bond` (hoặc `@bondprobe/bond-seller-mcp` khi tác nhân AI làm việc), tác nhân người mua dùng `@bondprobe/pay-mcp`. **Hãy thử với tác nhân AI của chính bạn, cục bộ và không cần tiền thực:** [`packages/pay-mcp/examples/bond-local`](packages/pay-mcp/examples/bond-local). Người bán được liệt kê trong [danh mục người bán](directory) (`bond_find_sellers`); nhà phát triển vận hành hai trong số đó: [CSV hoạt động ví](docs/services/wallet-csv.md) (1 USDC mỗi công việc) và biên lai giao dịch (0,1 USDC mỗi công việc). Ví dụ cấp mã với một dịch vụ người bán, một tác nhân người mua và một bản demo cục bộ: [`packages/bond-client/examples/job`](packages/bond-client/examples/job).

### PREQ trên hai dịch vụ của nhà phát triển
Từ 2026-11-28 03:34 UTC, hai dịch vụ do nhà phát triển bộ công cụ vận hành (CSV hoạt động ví và biên lai giao dịch) chỉ nhận USDC, trên Solana và Base, với giá 0,05 USD mỗi yêu cầu. Từ 2026-11-27 đến lúc đó chúng cũng nhận PREQ với cùng giá USD, dùng tỷ giá hằng ngày ([tùy chọn PREQ](packages/pay-server/README.md#preq-option)); tùy chọn đó đã tắt và chỉ được bật lại bởi một quyết định mới của người vận hành, công bố trên [trang công bố PREQ](https://claude.ai/artifact/S6UafAfViJk3DJeMsDMAja). Mọi PREQ mà các dịch vụ này nhận được đều tính là tài sản của người vận hành: nó không được bán hay chuyển nhượng, được đốt mỗi tháng một lần từ ví người bán, và mỗi giao dịch đốt được công bố trên trang đó. Chỉ rà soát nội bộ, chưa được kiểm toán độc lập.

## Bộ công cụ này không làm gì
- Nó **không vận hành một facilitator.** Việc xác minh và quyết toán thanh toán do các facilitator x402 bên ngoài thực hiện (ví dụ PayAI).
- Nó **không giữ tiền.** Thanh toán đi từ ví người mua trực tiếp tới địa chỉ nhận của người bán. Các két giao dịch của chương trình Bond chỉ do quy tắc của chương trình kiểm soát; không khóa BondProbe nào có thể di chuyển chúng.
- Nó **không đổi tiền tệ.** Tỷ giá PREQ chỉ được dùng để tính giá PREQ; không có chuyển đổi PREQ ↔ USDC.
- Nó **không nhận hay gửi thanh toán thay cho bất kỳ ai.** MCP thanh toán ký bằng ví của chính bạn trên máy bạn; SDK máy chủ chỉ lấy địa chỉ nhận công khai của bạn, không bao giờ lấy khóa ví của bạn.
- Nó **không phán xét, chấm điểm hay xếp hạng token** và không đưa ra lời khuyên đầu tư.

## Số lượng và đơn vị
USDC và PREQ đều có 6 chữ số thập phân. Trong các yêu cầu, hạn mức và nhật ký x402, số lượng được tính bằng **đơn vị nhỏ nhất** trừ khi có ghi chú khác: 1 USDC = 1.000.000 và **1 PREQ = 1.000.000 đơn vị nhỏ nhất**. Đầu ra công cụ thêm đơn vị bên cạnh mỗi số lượng (ví dụ `"amountDisplay": "140,000 PREQ"`).

## Phát triển
```bash
npm install
npm test
npm run typecheck
```
Node 20+. Các bài kiểm thử chạy ngoại tuyến (dữ liệu mainnet công khai đã ghi lại và các giả lập cục bộ).

## Tài sản token tùy chọn

Mặc định tắt. Không có gì ở đây cần thiết để dùng bộ công cụ; USDC không cần token.

- **PREQ**: một token SPL Token-2022 do đội ngũ bảo trì BondProbe công bố. Mint `aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX` (quyền mint và freeze đã tắt); kiểm tra trên chuỗi: https://explorer.solana.com/address/aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX
- **A402 (v1) đã bị ngừng khuyến nghị.** Nó không thuộc bất kỳ mặc định nào.

## Giấy phép
[Giấy phép Apache 2.0](LICENSE). Xem [NOTICE](NOTICE).

---
Thông tin thực tế từ dữ liệu công khai trên chuỗi. Không phải lời khuyên đầu tư.
