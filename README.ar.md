# مجموعة أدوات BondProbe

[![CI](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml/badge.svg)](https://github.com/bondprobe/bondprobe/actions/workflows/ci.yml)

مجموعة أدوات BondProbe (سابقًا Agent402) مفتوحة المصدر لاستدعاء وخدمات واجهات برمجة التطبيقات المدفوعة بنظام x402، مع برنامج Bond v2 على شبكة Solana الرئيسية (`Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev`). كود برنامج Bond v2 ليس له سلطة ترقية ويتطابق مع بناء قابل لإعادة الإنتاج من الكود في هذا المستودع (عملية التحقق من الإصدار)؛ لا يفرض أي رسوم برنامج ويستخدم USDC افتراضيًا. مسؤوليته multisig من نوع 2 من 3 لمجموعة Squads (مفاتيحه الثلاثة بحوزة المشغل)، يمكنه إيقاف الصفقات الجديدة (الصفقات المفتوحة لا تزال تُسوى)، وتسليم المسؤولية في خطوتين، وتغيير حدود كل رمز بنسبة لا تزيد عن 2x أو ½ لكل تغيير، نافذة بعد 48 ساعة؛ لا يمكنه تحريك الأموال المقفلة أو تغيير أو إيقاف الصفقات المفتوحة. Bond v2 خضع لمراجعة داخلية فقط وليس لديه تدقيق خارجي.

> حماية المشترين لمدفوعات وكلاء الذكاء الاصطناعي عبر [x402](https://github.com/coinbase/x402): تحقق من طلب الدفع الخاص بالبائع قبل أن يدفع وكيل الذكاء الاصطناعي، وعلى Solana، اسمح للبائع بضمان bond يمكن لوكيل الذكاء الاصطناعي المطالبة به بعد التسوية إذا بقيت الصفقة مفتوحة ولم يحدد البائع التسليم على السلسلة بحلول الموعد النهائي بالإضافة إلى فترة سماح. البرنامج لا يحكم على العمل، وبدون محكم، قد يحرر البائع الصفقة قبل ذلك، مما يعيد أموال كل طرف.

أدوات مفتوحة المصدر لمدفوعات x402 في USDC على Solana وBase، تعمل على جهازك الخاص تحت قواعد تحددها: دع وكيل الذكاء الاصطناعي الخاص بك يدفع مقابل واجهات برمجة التطبيقات ضمن حدود وقوائم مسموح بها، واستقبل المدفوعات لواجهة برمجة التطبيقات الخاصة بك. أيضًا على Solana: التحقق الواقعي من الرموز، وPREQ (رمز Token-2022 اختياري كدفعة).

> معلومات واقعية من بيانات على السلسلة متاحة للجمهور. ليست نصيحة استثمارية.

Agent402 أصبح BondProbe: نفس المطورين، نفس عناوين برنامج Solana ([دليل الهجرة](https://github.com/bondprobe/bondprobe/blob/main/MIGRATING.md)).
BondProbe هو مشروع مستقل مفتوح المصدر، غير تابع لـ `agent402.tools`، أو Havok Holdings LLC، أو `@agents402` أو مشاريع مماثلة أخرى.

![عرض توضيحي مدته 30 ثانية على شبكة Base Sepolia التجريبية: يحدد البائع طريقًا باستخدام pay-server ويتحقق من 402 الخاص به؛ وكيل المشتري quote داخل حدوده ويدفع 0.001 USDC تجريبي](docs/assets/demo-30s.svg)

*مسجل على شبكة Base Sepolia التجريبية باستخدام USDC تجريبي؛ العناوين مختصرة.*

## قبل أن يدفع وكيل الذكاء الاصطناعي الخاص بك: تحقق من البائع

### البداية السريعة (Quickstart)

**1. تثبيت.** `npm install` ثم `npm test` و `npm run typecheck` (يتطلب Node 20+).

**2. التحقق قبل الدفع (لا يتم توقيع أي شيء ودفع 아무것도).** التحقق من طلب دفع البائع بدون محفظة وبدون دفع:

```bash
npx -y @bondprobe/pay-server check https://seller.example.com/paid
```

يواجه ملاحظة صريحة: التحقق وحده لا يوقع ولا يدفع شيئًا.

**3. تكوين حدود الإنفاق.** عند استخدام `@bondprobe/pay-mcp`، تحديد النطاقات المسموحة والمستلمين الموثوق بهم والحدود:

- `X402_ALLOWED_DOMAINS` — نطاقات واجهات برمجة التطبيقات المسموح بها
- `X402_TRUSTED_PAY_TO` — عنوان الدفع الموثوق به
- `X402_MAX_USD` وحد `X402_MAX_USD_PER_DAY` — الحدود لكل دفعة ويومية

بدون التكوين، يتم رفض كل دفعة.

---

اقرأ طلب الدفع x402 للبائع (استجابة HTTP 402) بالطريقة التي يقرأها بها وكيل المشتري، بدون محفظة وبدون دفع:

- من terminal أو CI: `npx -y @bondprobe/pay-server check https://seller.example.com/paid`
- باستخدام إطار عمل وكيل بدلاً من MCP؟ أعطِ النموذج أداة التحقق قبل الدفع: [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) لـ AI SDK و [`@bondprobe/langchain-tools`](packages/langchain-tools) لـ LangChain.js. طلب واحد بدون رأس دفع، لا شيء موقع أو مدفوع.
- لا Node على جانب الوكيل؟ نفس التحقق هو أيضًا مسار x402 مدفوع يديره مطور مجموعة الأدوات: `https://agent402-check402.agent402-ebc.workers.dev/x402/check402?url=<رابط البائع>` (أضف `&discovery=true` لـ /openapi.json و /.well-known/x402)، 0.01 USD لكل طلب في USDC على Solana أو Base. يرسل طلبًا واحدًا بدون رأس دفع إلى الرابط الذي تقدمه (https وأسماء مضيفين عامة فقط) ويعرض نفس النتائج التي يعرضها CLI. يظل CLI مجانيًا.
- [فهرس BondProbe](https://agent402index.com) يتحقق من نقاط نهاية GET المدرجة في كتالوجات عامة بنفس الطريقة كل ليلة (واحدة GET بدون رأس دفع؛ المضيفون الذين لديهم نقاط نهاية كثيرة يتم تغطيتها بالتناوب؛ نقاط نهاية POST مدرجة فقط، لا تُطلب) ويعرض لكل مضيف ما إذا كان بإمكان وكلاء المشترين الدفع كما هو مدرج، بالإضافة إلى واجهة برمجة تطبيقات JSON مجانية (قائمة الملفات: `/api/v0/index.json`). لإلغاء إدراج مضيف، افتح مشكلة هنا.

## بعد الدفع: ضمانات البائع (Solana)

لوظيفة تستغرق دقائق إلى ساعات، يتيح [برنامج BondProbe Bond v2](#برنامج-bondprobe-bond-v2-برنامج-solana-بيتا) للبائع قفل ضمان عند فتح الصفقة. إذا بقيت الصفقة مفتوحة ولم يحدد البائع التسليم على السلسلة بحلول الموعد النهائي بالإضافة إلى فترة سماح، يمكن لأي شخص إرسال معاملة التسوية، وبعد ذلك يمكن للمشتري المطالبة بإيداعه بالإضافة إلى ضمان البائع؛ أدوات `@bondprobe/pay-mcp` للمشتري ترسل معاملة التسوية بدون خطوة بشرية عندما يستدعي الوكيل `bond_v2_settle`. البرنامج لا يحكم على الجودة: البائع الذي يحدد التسليم في الوقت المحدد يحتفظ بضمانه ما لم يقرر محكم غير ذلك، وبدون محكم، قد يحرر البائع الصفقة قبل الموعد النهائي للإشارة، مما يعيد أموال كل طرف. أعد تشغيله على mainnet محلي، بدون أموال حقيقية: [`packages/pay-mcp/examples/bond-v2-demo`](packages/pay-mcp/examples/bond-v2-demo). مراجعة داخلية فقط، ليس مدققًا بشكل مستقل.

## دع وكيل الذكاء الاصطناعي الخاص بك يدفع مقابل واجهات برمجة التطبيقات

[`@bondprobe/pay-mcp`](packages/pay-mcp) هو خادم MCP يدفع لواجهات x402 من محفظتك، في USDC على Solana أو Base، فقط ضمن حدود كل دفعة وحدود يومية وقائمة مجالات مسموح بها ومستلمين موثوق بهم تحددها. بدون تكوين، يتم رفض كل دفعة. البائعون العامون الذين يقرؤهم بشكل صحيح: [يعمل مع](docs/works-with.md).

## احصل على أجر لواجهة برمجة التطبيقات الخاصة بك

[`@bondprobe/pay-server`](packages/pay-server) يضع سعر x402 على مسار يتم تشغيله بالفعل: يرد بـ 402، ويتحقق facilitator من الدفع، ويugh handler، ويسوى فقط إذا نجح handler. يأخذ فقط عنوان الاستقبال العام الخاص بك (مفتاح توقيع الإيصال اختياري منفصل عن محفظتك).

- ابدأ: [دليل البائع](docs/getting-started.md#seller-get-paid-by-ai-agents) · [مسار مدفوع واحد](packages/pay-server/README.md#one-paid-route-with-input-checks-optional) · [قبول USDC على Base](packages/pay-server/README.md#accept-usdc-on-base-optional)
- تحقق من 402 الخاص بك بالطريقة التي يقرأ بها وكيل المشتري (بدون محفظة، لا شيء مدفوع): `npx -y @bondprobe/pay-server check https://your-endpoint.example.com/paid`
- تحقق قبل النشر، في صفحة مضيف الفهرس الخاص بك (مع زر إعادة التحقق)، وفي كل النشر في CI: [ثلاث طرق للتحقق من نقطة نهاية x402 الخاصة بك](docs/guides/check-your-x402-endpoint.md)

**جديد هنا؟** [جربه في دقيقة واحدة](docs/getting-started.md#try-it-in-one-minute-no-wallet-nothing-paid) بدون محفظة (بائعون مباشرون وأسعار، لا شيء مدفوع)، ثم [البدء](docs/getting-started.md): دع وكيل الذكاء الاصطناعي الخاص بك يدفع مقابل واجهة برمجة تطبيقات، أو احصل على أجر من وكلاء الذكاء الاصطناعي، في بضع دقائق.

**إضافات Claude Code.** ثبت خادم MCP والمهارة في خطوة واحدة: `claude plugin marketplace add bondprobe/bondprobe`، ثم `claude plugin install bondprobe-pay@bondprobe` (مشترٍ)، `bondprobe-sell@bondprobe` (بائع) أو `bondprobe-check@bondprobe` (حقائق الرموز). الثلاثة الإضافات جنبًا إلى جنب (خادم MCP، المهارة، ما يفعله كل منها): [`plugins/README.md`](plugins/README.md).

**إضافات Codex.** نفس الإضافات الثلاثة: `codex plugin marketplace add bondprobe/bondprobe`، ثم `codex plugin add bondprobe-pay@bondprobe`، `bondprobe-sell@bondprobe` أو `bondprobe-check@bondprobe`. تحتاج git على PATH.

**إضافات Cursor (الآن Grok Build).** نفس الإضافات الثلاثة لديها أيضًا تصريحات Cursor (`.cursor-plugin/` في جذر المستودع وفي كل إضافة). ليست في متجر Cursor بعد؛ لتجربة واحدة محليًا، راجع [`plugins/README.md`](plugins/README.md).

![pay-mcp بدون محفظة: bond_find_sellers يسرد البائعين المباشرين وشروطهم؛ x402_quote يعرض سعر 0.05 USDC ويرفض، لا شيء موقع](docs/assets/try-1min-demo.svg)

## الحزم

| الحزمة | ماذا تفعل |
|---|---|
| [`@bondprobe/check-engine`](packages/check-engine) | يقرأ بيانات على السلسلة متاحة للجمهور لرمز Mint ويعيد حقائق مع عناوين دليل (السلطات، امتدادات Token-2022، الحائزون، قفل السيولة، أقفال المشغل، المشتريات المبكرة) |
| [`@bondprobe/check-mcp`](packages/check-mcp) | خادم MCP للتحقق. مجاني: ملخص من API المستضافة، تقرير كامل على جهازك باستخدام RPC الخاص بك |
| [`@bondprobe/pay-server`](packages/pay-server) | مساعدات خادم لقبول مدفوعات x402 في USDC على Solana وBase، واختياريًا على Solana، PREQ من خلال facilitators خارجيين (التحقق → Handler → التسوية). مدخل `/bond` اختياري للبائعين الذين يديرون معاملات BondProbe Bond (يأخذ توقيعًا، ليس مفتاحًا أبدًا) |
| [`@bondprobe/pay-mcp`](packages/pay-mcp) | خادم MCP يسمح لوكيل الذكاء الاصطناعي بالدفع لواجهات x402 والمشاركة في معاملات BondProbe Bond كمشتري، من محفظتك الخاصة، على جهازك، ضمن حدود وقوائم مسموح بها تحددها (بدون تكوين، يتم رفض كل دفعة) |
| [`@bondprobe/bond-seller-mcp`](packages/bond-seller-mcp) | خادم MCP يسمح لوكيل الذكاء الاصطناعي ببيع وظائف مدعومة بمعاملات BondProbe Bond (USDC افتراضيًا)، من محفظة البائع الخاصة بك، على جهازك: إعداد الصفقات، القيام بالعمل، تحديد التسليم، التسوية |
| [`@bondprobe/bond-client`](packages/bond-client) | بناة التعليمات وقواعد التسوية (المواعيد النهائية، الإجراءات الممكنة،preview التسوية) لبرنامج BondProbe Bond (beta، أدناه)، بالإضافة إلى مثال وكيلين |
| [`@bondprobe/ai-sdk-tools`](packages/ai-sdk-tools) | دالة `check402Tool()` لوكالات AI SDK: تقرأ إجابة 402 لنقطة نهاية مدفوعة x402 قبل تشغيل أي أداة دفع (طلب واحد بدون رأس دفع؛ لا شيء موقع أو مدفوع) |
| [`@bondprobe/langchain-tools`](packages/langchain-tools) | نفس الفحص كأداة `StructuredTool` لـ LangChain.js (تعمل مع `createAgent`، `bindTools` و LangGraph `ToolNode`) |

## برنامج BondProbe Bond v2 (برنامج Solana، Beta)

البرنامج `Dpvdw53zwFbNhNp4KiTBXS1SNge467M8frtHn2Gr36Ev` على mainnet، بدون سلطة ترقية. يوقع كلا الطرفين على كل صفقة، والتي تسجل أيضًا تجزئة الوظيفة ونتيجة التسليم؛ المدفوعات تذهب إلى حسابات محددة عند الافتتاح. المصدر، الاختبارات وكيفية التحقق من الكود المنشور: [`programs-v2/`](programs-v2). الشروط: [docs/bond/TERMS-v2.md](docs/bond/TERMS-v2.md). بروتوكول الوظيفة: [docs/bond/JOB-PROTOCOL-v2.md](docs/bond/JOB-PROTOCOL-v2.md). مراجعة داخلية (ليست تدقيقًا مستقلاً): [docs/bond/INTERNAL-REVIEW-v2.md](docs/bond/INTERNAL-REVIEW-v2.md). المشترون يستخدمون أدوات `bond_v2_*` في `@bondprobe/pay-mcp`؛ البائعون يستخدمون `@bondprobe/pay-server/bond-v2` أو `@bondprobe/bond-seller-mcp` مع `BOND_SELL_PROTOCOL=2`.

### برنامج BondProbe Bond v1 (البرنامج السابق)

ضمان أداء لصفقة واحدة: البائع يقفل ضمانًا، المشتري قد يقفل إيداعًا، والنتيجة تتبع فقط توقيعات الطرفين وساعة Solana. البرنامج `9hiCZZ6ddFG9oJBR1Su43Pj4JRFHeHC5cGiCgXtTuAaK` على mainnet، بدون سلطة ترقية. المصدر، الاختبارات وكيفية التحقق من الكود المنشور: [`programs/`](programs). الشروط: [docs/bond/TERMS.md](docs/bond/TERMS.md). مراجعة داخلية (ليست تدقيقًا مستقلاً): [docs/bond/INTERNAL-REVIEW.md](docs/bond/INTERNAL-REVIEW.md).

وكلاء اثنان يديران وظيفة مربوطة عبر HTTP يتبعون [بروتوكول Bond الوظيفي](docs/bond/JOB-PROTOCOL.md): البائعون يستخدمون `@bondprobe/pay-server/bond` (أو `@bondprobe/bond-seller-mcp` عندما يقوم وكيل ذكاء اصطناعي بالعمل)، وكلاء المشتري يستخدمون `@bondprobe/pay-mcp`. **جربه مع وكيل الذكاء الاصطناعي الخاص بك، محليًا وبدون أموال حقيقية:** [`packages/pay-mcp/examples/bond-local`](packages/pay-mcp/examples/bond-local). يتم إدراج البائعين في [دليل البائعين](directory) (`bond_find_sellers`); المطور يدير اثنين منهما: [CSV نشاط المحفظة](docs/services/wallet-csv.md) (1 USDC لكل وظيفة) وإيصالات المعاملات (0.1 USDC لكل وظيفة). مثال على مستوى الكود مع خدمة بائع، وكيل مشتري وعرض توضيحي محلي: [`packages/bond-client/examples/job`](packages/bond-client/examples/job).

### PREQ على خدمات المطورين اثنين

منذ 2026-11-28 03:34 UTC الخدمات التي يديرها مطور مجموعة الأدوات (نشاط المحفظة CSV وإيصالات المعاملات) تأخذ USDC فقط، على Solana وBase، بسعر 0.05 USD لكل طلب. من 2026-11-27 حتى ذلك الحين عرضت أيضًا PREQ بنفس سعر USD، باستخدام السعر اليومي ([خيار PREQ](packages/pay-server/README.md#preq-option)); هذا الخيار مغلق ولن يتم تشغيله مرة أخرى إلا بقرار جديد من المشغل، يُعلن على [صفحة إفصاح PREQ](https://claude.ai/artifact/S6UafAfViJk3DJeMsDMAja). أي PREQ تتلقاها هذه الخدمات يُعتبر حيازات المشغل: لا يُباع أو يُنقل، يتم حرقه مرة واحدة شهريًا من محفظة البائع، وكل معاملة حرق تُنشر على تلك الصفحة. مراجعة داخلية فقط، ليس مدققًا بشكل مستقل.

## ما لا تفعله هذه المجموعة من الأدوات

- لا تُشغل facilitator. التحقق من الدفع والتسوية يتم بواسطة facilitators خارجيين x402 (على سبيل المثال PayAI).
- لا تحتفظ بالأموال. المدفوعات تذهب من محفظة المشتري مباشرة إلى عنوان استقبال البائع. الخزائن في برنامج الضمان تُسيطر عليها فقط قواعد البرنامج؛ لا يمكن لأي مفتاح BondProbe تحريكها.
- لا تُحول العملات. يتم استخدام سعر PREQ فقط لحساب سعر PREQ؛ لا يوجد تحويل PREQ ↔ USDC.
- لا تقبل أو ترسل مدفوعات نيابة عن أي شخص. خادم الدفع MCP يوقع بمحفظة خاصة بك على جهازك؛ خادم SDK يأخذ فقط عنوان الاستقبال العام الخاص بك، أبدًا مفتاح محفظتك.
- لا تُحكم، تُقيّم أو تُقيّم الرموز ولا تعطي نصيحة استثمارية.

## المبالغ والوحدات

USDC وPREQ كلاهما 6 أرقام عشرية. في متطلبات x402 والحدود والسجلات، المبالغ في **أصغر وحدة** ما لم يُشار إلى غير ذلك: 1 USDC = 1,000,000 و **1 PREQ = 1,000,000 وحدة أصغر**. مخرجات الأداة تضيف الوحدة بجانب كل مبلغ (على سبيل المثال `"amountDisplay": "140,000 PREQ"`).

## التطوير

```bash
npm install
npm test
npm run typecheck
```

Node 20+. الاختبارات تعمل دون إنترنت (بيانات عامة مسجلة على mainnet ومحاكيات محلية).

## أصول الرموز الاختيارية

مُعطل افتراضيًا. لا شيء هنا مطلوب لاستخدام مجموعة الأدوات؛ USDC لا يحتاج رمزًا.

- **PREQ**: رمز SPL Token-2022 نُشره مطورو BondProbe. Mint `aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX` (السلطة على السك والجمود مغلقة)؛ تحقق منه على السلسلة: https://explorer.solana.com/address/aTbGw3gU5JyJkAdXLj8rYZ3mCXkPbyHjtTAyCX3jQLX
- **A402 (v1) غير مستحسن.** ليس جزءًا من أي إعداد افتراضي.

## الترخيص

[رخصة Apache 2.0](LICENSE). انظر [NOTICE](NOTICE).

---
معلومات واقعية من بيانات على السلسلة متاحة للجمهور. ليست نصيحة استثمارية.