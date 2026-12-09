# Holoforge — تقرير المعمارية: كل مكتبة بتعمل إيه وبتكلم مين

> المصدر: الكود الفعلي في `Holoforge.zip` (آخر نسخة فيها الباتشات بتاعة الـ gizmo والـ Walk والـ IES وقايمة الكشافات).
> خرايط الـ imports بين وحدات الـ web اتحسبت بسكريبت من الـ `import` الحقيقية، مش من الذاكرة.
> الخرايط بصيغة **mermaid**: بتتعرض في GitHub وVS Code (Markdown Preview Mermaid) وObsidian.

---

## 1. الصورة الكبيرة

Holoforge منصة لبناء بيئات 3D (مباني، غرف، كشافات) وتجربتها. الكود مقسم لـ 4 طبقات:

| الطبقة | المجلد | الدور في جملة |
|---|---|---|
| **الواجهة** | `apps/web` | التطبيق اللي بيشتغل في المتصفح: رسم المسقط، 3D، Walk، الأدوات، الحفظ |
| **العقل (الحسابات)** | `packages/plan-kernel` | هندسة الغرف والحيطان والكشافات والمشي، **من غير** متصفح ولا three.js |
| **العقود المشتركة** | `packages/schema`, `packages/i18n` | شكل ملف المشروع (JSON Schema) وترجمات عربي/إنجليزي |
| **الخادم** | `apps/api-php`, `apps/api`, `workers/*` | الحفظ والدخول والنسخ التاريخية، وتحويل DWG وFBX |

### 1.1 خريطة النظام

```mermaid
flowchart LR
  user(["المستخدم<br/>(المتصفح)"])
  web["apps/web<br/>Vite + TypeScript + three.js"]
  kernel["packages/plan-kernel<br/>حسابات نقية"]
  i18n["packages/i18n<br/>en.json / ar.json"]
  phpapi["apps/api-php<br/>PHP بسيط، من غير framework"]
  laravel["apps/api<br/>Laravel 12 + Horizon"]
  devsrv["apps/web/dev-server<br/>API تجريبي :8787"]
  mysql[("MySQL<br/>جداول hf_*")]
  mysql2[("MySQL<br/>المخطط الكامل")]
  redis[("Redis")]
  dwg["workers/dwg-convert<br/>Railway + ODA"]
  blender["workers/blender-convert<br/>Railway + Blender"]
  plugins["dwg-plugin / fbx-plugin<br/>(وقت التطوير بس)"]

  user --> web
  web --> kernel
  web --> i18n
  web -->|"/api/v1 نفس الموقع<br/>cookie + CSRF"| phpapi
  web -.->|"npm run dev: proxy /api"| devsrv
  web -.->|"بديل لنفس العقد"| laravel
  phpapi --> mysql
  phpapi -->|"POST /convert/dwg"| dwg
  laravel --> mysql2
  laravel --> redis
  web --- plugins
  plugins -->|"/__dwg"| dwg
  plugins -->|"/__fbx"| blender
```

**ملاحظات مهمة:**

- الموقع الحي بيتكلم مع **`api-php`** (نفس الدومين، من غير ما تكتب عنوان سيرفر). الـ **Laravel** و**الـ dev-server** بيتكلموا بنفس العقد (`docs/API_BUILDER.md`) فالواجهة مش بتفرق.
- `/__dwg` و`/__fbx` موجودين في `npm run dev` بس. على الموقع الحي التحويل بيمر عبر `api-php` (`/convert/dwg`)، وتحويل FBX لسه "الخطوة الجاية" حسب تعليق `fbx-plugin.ts`.
- جداول `api-php` (6 جداول `hf_*`) منفصلة عن جداول Laravel (حوالي 20 جدول). مش نفس الـ database schema.

---

## 2. الـ monorepo: مين بيعتمد على مين

```mermaid
flowchart TB
  subgraph apps["apps/"]
    web["web"]
    apiphp["api-php"]
    api["api (Laravel)"]
  end
  subgraph packages["packages/"]
    kernel["plan-kernel"]
    schema["schema"]
    i18n["i18n"]
  end
  subgraph ext["مكتبات خارجية"]
    three["three 0.187"]
    immer["immer 11"]
    clipper["clipper2-js"]
    earcut["earcut"]
    ajv["ajv (اختبارات)"]
  end

  web -->|"import"| kernel
  web -->|"import JSON مباشر"| i18n
  web --> three
  web --> immer
  kernel --> clipper
  kernel --> earcut
  schema --> ajv
  schema -.->|"نفس الشكل<br/>SceneMigrator.php"| api
  apiphp -.->|"PlanGuard: فحص دفاعي<br/>للشكل والحجم"| kernel
```

- `plan-kernel` **مفيهوش** three.js ولا DOM. عشان كده بيتختبر بسهولة ويقدر يشتغل في worker.
- `schema` مفيش `web` بيستورده وقت التشغيل. ده عقد لملف المشروع v2 + مهاجر من v1 + مدقق، وبيتشارك مع جهة PHP.
- `i18n` مفيهوش كود تشغيل. فيه ملفات الترجمة و`scripts/check.mjs` اللي بيتأكد في الـ CI إن كل مفتاح موجود في اللغتين وإن الـ placeholders متطابقة.
- `api-php/PlanGuard.php` مش بيكرر منطق الهندسة. بيتأكد بس إن المشروع شكله سليم ومفيهوش مراجع ناقصة، علشان عميل مخرّب ما يبوّظش مشروع.

---

## 3. `packages/plan-kernel` — العقل

**قاعدة الكل:** الوحدات بالمتر، المحاور X وZ على المسقط وY لفوق، وأي تعديل بيتفحص الأول ولا يتكتب في الـ plan غير لو كل الفحوصات عدّت (يعني تعديل مرفوض مبيغيرش حاجة).

### 3.1 طبقات الـ kernel

```mermaid
flowchart TB
  subgraph base["الأساس"]
    model["model.ts<br/>أنواع البيانات"]
    plan["plan.ts<br/>إنشاء plan والبحث فيه"]
    geo["geometry/<br/>polygon, clip, units"]
    vpool["graph.ts<br/>مجمع الرؤوس المشتركة"]
  end
  subgraph edit["التعديل"]
    rooms["rooms.ts<br/>صنع الغرف وفحصها"]
    editm["edit.ts<br/>تعديل الغرفة الموجودة"]
    place["place.ts<br/>تحريك وإلصاق وتقسيم"]
    openings["openings.ts<br/>أبواب وشبابيك"]
    levels["levels.ts<br/>الأدوار"]
    stairs["stairs.ts<br/>السلالم"]
    materials["materials.ts<br/>الخامات"]
    models["models.ts<br/>موديلات GLB والـ props"]
    fixtures["fixtures.ts<br/>الكشافات والمكتبة"]
  end
  subgraph out["المخرجات"]
    walls["walls.ts<br/>مساحة الحيطان"]
    mesh["mesh.ts<br/>مثلثات للـ 3D والتصدير"]
    walk["walk.ts<br/>المشي والتصادم"]
  end
  subgraph other["مستقل"]
    ies["ies.ts<br/>قراءة ملفات IES"]
    env["environment.ts<br/>الشمس والسما"]
    building["building.ts<br/>قراءة مبنى من مثلثات"]
  end

  plan --> model
  vpool --> plan
  rooms --> vpool
  rooms --> geo
  editm --> rooms
  place --> editm
  openings --> rooms
  levels --> plan
  stairs --> levels
  stairs --> editm
  materials --> editm
  models --> editm
  fixtures --> editm
  fixtures --> ies
  fixtures --> levels
  walls --> geo
  mesh --> walls
  mesh --> openings
  mesh --> stairs
  walk --> mesh
  walk --> stairs
  walk --> openings
  building --> rooms
  building --> vpool
  env --> model
  ies --> model
```

(الأسهم مبسطة: كل ملف بيعتمد كمان على `model` و`plan`، ما اترسمش علشان الخريطة تتقري.)

### 3.2 كل ملف بيعمل إيه

| الملف | مسؤول عن | بيتكلم مع |
|---|---|---|
| `model.ts` | تعريف أنواع الـ plan: غرف، رؤوس، أدوار، props، مواد، كشافات. مفيهوش imports | — |
| `plan.ts` | بيعمل plan جديد (دور أرضي 3.2 م وبلاطة 0.2 م) وبيدور على الأدوار والغرف | `model` |
| `geometry/polygon.ts` | رياضيات المضلعات: مساحة، اتجاه، تقاطع، نقطة جوه مضلع | `model` |
| `geometry/clip.ts` | غلاف حول **Clipper2** (قص ودمج مضلعات). بيحول المتر لمليمتر صحيح علشان مفيش انحراف عشري | `clipper2-js`, `polygon` |
| `geometry/units.ts` | تقريب لأقرب مليمتر | — |
| `graph.ts` | مجمع الرؤوس: أي رأسين أقرب من 1 سم بيندمجوا، فالركن المشترك بين غرفتين بيتخزن مرة | `plan`, `units` |
| `rooms.ts` | إنشاء الغرف (بمقاس أو إحداثيات أو رسم) وكلها بتعدي نفس الفحوصات | `graph`, `clip`, `polygon` |
| `edit.ts` | تغيير مقاس غرفة، تحريك ركن، مسح، مع فحص كل الغرف المتأثرة قبل الكتابة | `rooms`, `openings` |
| `place.ts` | تحريك الغرف، الإلصاق بفجوة دقيقة (`attach`)، التقسيم، وإعادة تطبيق القيود | `edit`, `clip`, `graph` |
| `openings.ts` | الأبواب والشبابيك: مكانها على ضلع الغرفة، الفحص (INV4)، التعديل | `rooms`, `graph` |
| `levels.ts` | ارتفاع كل دور فوق الأرض (مجموع اللي تحته) وإضافة دور فوق | `plan` |
| `stairs.ts` | عدد الدرجات (`ceil(H/0.18)`)، الفتحة في الأرضية اللي فوق، فحص إنك تقدر تطلع | `levels`, `edit`, `clip` |
| `walls.ts` | مساحة حيطان الدور كمضلعات فيها فتحات من سُمك الحيطة | `clip` |
| `mesh.ts` | يحول الدور لمثلثات (أرضيات، حيطان بفتحات، أسقف، بلاطة) للـ 3D وللـ GLB | `walls`, `openings`, `stairs`, `earcut` |
| `walk.ts` | شخصية بكبسولة: جاذبية وقفز وتصادم بالحيطان والأبواب والسلالم. بدون three.js وبدون ساعة | `mesh`, `stairs`, `openings`, `levels` |
| `building.ts` | الاتجاه العكسي: مثلثات موديل ← أدوار وغرف (أرضية = سطح كبير بيبص لفوق...) | `rooms`, `graph`, `clip` |
| `materials.ts` | الخامات بتتخزن مرة وتتشارك بالـ id (أرضية خشب واحدة لعدة غرف) | `edit`, `rooms` |
| `models.ts` | موديلات GLB (بتتخزن مرة في `plan.models`) والـ props، واستخدام موديل كجسم كشاف | `edit`, `rooms` |
| `fixtures.ts` | الكشافات كصفوف أرقام (13 عمود)، الأنواع، المجموعات، مكتبة الأنواع المشتركة، ميزانية الإضاءة (`lightSources`) | `ies`, `levels`, `rooms`, `edit` |
| `ies.ts` | قراءة ملف IES (LM-63) واستخراج الـ beam (50%) والـ field (10%) والـ lumens | `model` |
| `environment.ts` | موضع الشمس ولونها وسطوع السما من خط العرض والتاريخ والوقت | `model` |
| `index.ts` | بيصدّر كل حاجة لـ `@holoforge/plan-kernel` | الكل |

> **لماذا الكشافات صفوف أرقام؟** الآلاف منهم لازم يبقوا رخاص في التخزين والتعديل والـ undo والرسم. الصف بيحمل رقم النوع بس، والنوع (شكل، فيض، beam، IES) متخزن مرة.

---

## 4. `apps/web` — الواجهة

### 4.1 خريطة الاعتماد (من الـ imports الفعلية)

```mermaid
flowchart TB
  subgraph screens["الشاشات"]
    landing["views/landing"]
    plan2d["views/plan2d"]
    walk["views/walk"]
    view3d["views/view3d"]
  end
  subgraph editing["التحرير"]
    tools["tools/"]
    uidir["ui/"]
    state["state/store.ts"]
  end
  subgraph domain["خدمات"]
    server["server/"]
    projects["projects/"]
    imp["import/"]
    exp["export/"]
    lab["lab/"]
    stairsdir["stairs/"]
    render["render/"]
  end

  plan2d --> tools
  plan2d --> uidir
  walk --> view3d
  tools --> uidir
  tools --> state
  tools --> stairsdir
  tools --> lab
  uidir --> state
  uidir --> server
  uidir --> projects
  uidir --> imp
  uidir --> render
  view3d --> exp
  view3d --> lab
  view3d --> render
  view3d --> stairsdir
  exp --> view3d
  stairsdir --> lab
  lab --> imp
  imp --> lab
  lab --> uidir
  lab --> state
  server --> projects
  landing --> server
  landing --> projects
```

الخريطة دي فيها **العلاقات الداخلية بس** علشان تتقري. اللي سايبه برا الرسم:

- `app.ts` بيركّب كل الوحدات (هو "الجذر": بيستورد الشاشات والـ ui والـ state والـ import/export والـ projects والـ server).
- **kernel** بيستورده تقريباً كله: `state`, `tools`, `ui`, `projects`, `import`, `export`, `lab`, `stairs`, `render`, `views/*`.
- **three** بتستخدمه شاشات `plan2d` و`view3d` و`walk`، ومعاهم `export` و`import` و`render`.
- **immer** بيستخدمه `state/store.ts` و`lab` و`views/landing`.
- **i18n.ts و units.ts** بيستخدمهم `state`, `ui`, `tools`, `views/*`, `lab`.
- كل الشاشات بتقرأ `state` وبتشترك في `ui/`.

**أشياء ملحوظة في الخريطة:**

- `export ⇄ view3d`: التصدير بيستعمل `sceneBuilder` و`propsScene` بتوع الـ 3D علشان "اللي بتشوفه هو اللي بيتصدّر"، وفي المقابل `view3d` و`fixtureScene` بيستوردوا `orient.ts` و`lights.ts` من `export`. دايرة بين وحدتين، شغالة لكنها اقتران ضيق.
- `lab ⇄ import`: ملفات مختبر الإضاءة (Aura وStatue) بتتحول لبيئات عن طريق `import/`، و`import/` بيقرأ منها.
- `stairs → lab`: `stairs.ts` بيقرأ `labDims` و`labModel` علشان يتعامل مع مستويات مختبر Aura.

### 4.2 كل وحدة بتعمل إيه وبتكلم مين

| الوحدة | مسؤولة عن | بتكلم | الملفات الأساسية |
|---|---|---|---|
| `main.ts`, `app.ts` | نقطة البداية. شاشتين حسب العنوان: `#/` المشاريع، `#/p/<id>` المحرر. بيربط الـ canvas بالـ panels بالـ store ويظبط اللغة والثيم على `<html>` | الكل | `app.ts` |
| `state/` | **مكان الحالة الوحيد**: الـ plan والتحديد والأداة والوحدة. التعديل عبر `edit()` بـ immer patches فالـ undo/redo بياخد بايتات قليلة (مش نسخة من الـ plan). `store.ts` | `immer`, kernel, `i18n`, `units` | `store.ts` |
| `tools/` | أدوات المسقط (غرفة بمقاس، رسم، إلصاق، تقسيم، باب/شباك، سلم، **كشاف**). كل أداة: `click/move/key/overlay` | kernel, `ui`, `state`, `stairs`, `lab` | `drawRoom.ts`, `snap.ts`, `pick.ts`, `fixtureTool.ts` |
| `ui/` | شريط علوي وجانبي وسفلي، الـ inspector، الـ drawer، حقول الإدخال، الـ modals، الـ toast، **مكتبة الكشافات** | kernel, `state`, `server`, `projects`, `import`, `render` | `chrome.ts`, `panels.ts`, `fields.ts`, `fixtureManager.ts` |
| `views/plan2d` | شاشة المسقط (three.js بكاميرا orthographic): شبكة، حيطان، غرف، pan/zoom، تحديد | `tools`, `ui`, `state`, kernel, `three` | `planView.ts`, `viewTransform.ts` |
| `views/view3d` | شاشة الـ 3D: بناء المشهد من مثلثات الـ kernel، الكشافات والأضواء، الـ props، الـ gizmo | kernel, `three`, `export`, `lab`, `render`, `stairs`, `state` | `view3d.ts`, `sceneBuilder.ts`, `fixtureScene.ts`, `iesCookie.ts` |
| `views/walk` | المشي بشخصية. الفيزياء في الـ kernel، الملف ده بيحول الماوس والكيبورد لـ input ويرسم. واختيار نقطة البداية (`startPicker`) | `view3d`, kernel, `three` | `walkView.ts`, `startPicker.ts` |
| `views/landing` | صفحة المشاريع: محفوظة على السيرفر + معلقة في المتصفح | `projects`, `server`, `ui` | `landing.ts` |
| `projects/` | مكتبة المشاريع **محلية أولاً** (IndexedDB) خلف واجهة `Backend`، والحفظ التلقائي والصور المصغرة | kernel | `library.ts`, `autosave.ts`, `thumbnail.ts`, `summary.ts` |
| `server/` | طبقة HTTP رفيعة: توكن/كوكي، أخطاء موحدة، `ServerBackend` بنفس واجهة `Backend` فكل الشاشات تشتغل بدون تغيير | `projects`, kernel | `api.ts`, `serverBackend.ts`, `session.ts` |
| `import/` | استيراد: DXF/DWG (قراءة خطوط، إغلاق فجوات، غرف من خطوط، أبواب من أقواس)، GLB كمبنى أو كموديل، ملفات Aura وStatue، JSON | kernel, `three`, `lab` | `dxf.ts`, `roomsFromLines.ts`, `healGaps.ts`, `buildingFromGlb.ts`, `glb.ts` |
| `export/` | GLB: نفس مثلثات الـ 3D بالمتر، وكل كشاف يتحول لـ light حقيقي (`KHR_lights_punctual`) علشان Unity وBlender | kernel, `three`, `view3d`, `render` | `glb.ts`, `lights.ts`, `orient.ts` |
| `lab/` | منطق مختبر إضاءة Aura Mall: ملف المختبر (`plan.lighting.raw`)، التعديلات، لوحة التحكم، قراءة IES كمخروط | kernel, `immer`, `state`, `ui`, `import` | `labModel.ts`, `labEdits.ts`, `labPanel.ts`, `ies.ts` |
| `stairs/` | رياضيات السلالم وروابط الأبواب (بدون DOM ولا three.js) | kernel, `lab` | `stairs.ts` |
| `render/` | خامات السطوح: أنماط مرسومة على canvas (بدون ملفات تتحمل)، والصور المختارة | kernel, `three` | `textures.ts` |
| `i18n.ts`, `units.ts` | مترجم صغير لكتالوجات `packages/i18n`، ووحدات الأطوال (م/سم/مم): المخزن دايماً متر | `packages/i18n` | — |

حجم الكود تقريباً (أسطر): `ui` 1033، `view3d` 1024، `lab` 950، `import` 814، `plan2d` 706، `tools` 682.

### 4.3 المفتاح: تعديل واحد بيمشي إزاي

```mermaid
sequenceDiagram
  participant U as المستخدم
  participant T as أداة / inspector
  participant S as state/store
  participant K as plan-kernel
  participant V as الشاشات (2D / 3D / Walk)
  participant A as autosave

  U->>T: يغير قيمة أو يضغط على المسقط
  T->>S: runEdit(store, fn)
  S->>K: fn(draft) داخل immer
  K-->>S: ok / رفض + أسباب
  alt مقبول
    S->>S: patches للـ undo و redo
    S-->>V: subscribe: changed = plan
    S-->>A: علّم المشروع تغيّر
  else مرفوض
    S-->>T: لا history ولا تغيير. الأسباب في toast
  end
  V->>V: إعادة رسم عند الطلب فقط
```

### 4.4 مسار الحفظ

```mermaid
sequenceDiagram
  participant A as projects/autosave
  participant B as Backend (library / server)
  participant API as server/api.ts
  participant P as api-php
  participant DB as MySQL

  A->>B: save(plan, baseRevision)
  alt محلي
    B->>B: IndexedDB
  else على السيرفر
    B->>API: PUT /builder-projects/{id}
    API->>P: cookie + رأس CSRF
    P->>P: Auth ← PlanGuard ← Store.save
    P->>DB: معاملة: قفل الصف، قارن الـ base
    alt الـ base قديم
      P-->>API: 409 stale
      API-->>A: ApiError: حوار "احتفظ بنسختي أو خد نسخته"
    else
      P-->>API: 200 revision جديد
    end
  end
```

---

## 5. خط إنتاج الإضاءة (الكشافات)

ده أكتر جزء اتغير مؤخراً: من حساب الضوء في الـ kernel لحد ما يتشاف على الحيطة.

```mermaid
flowchart LR
  rows["صفوف الكشافات<br/>plan.fixtures.rows"]
  types["الأنواع<br/>FixtureType"]
  ies["plan.ies<br/>ملفات IES (مخزنة مرة)"]
  models["plan.models<br/>أجسام GLB (مخزنة مرة)"]
  ls["fixtures.lightSources<br/>أقرب N كشاف + تجميع الباقي"]
  fs["fixtureScene.ts<br/>أجسام + أضواء حقيقية"]
  cookie["iesCookie.ts<br/>texture شكل الضوء"]
  three["three: SpotLight<br/>map + ظلال"]
  glb["export/lights.ts<br/>KHR_lights_punctual"]

  rows --> ls
  types --> ls
  ies --> types
  models --> types
  ls --> fs
  types --> fs
  ies --> cookie
  cookie --> fs
  fs --> three
  rows --> glb
  types --> glb
```

- **`lightSources`** (kernel): بيختار الكشافات الأقرب للكاميرا (حد أقصى 24)، والباقي بيتجمع في عناقيد نقطية، علشان الأداء.
- **`iesCookie.ts`** (web): بيبني texture نصف دقة (HalfFloat 512²) فيها `I(زاوية)/Imax` وبتتعكس من خلال مخروط الـ SpotLight، وبتتخزن مرة لكل نوع. المخروط بيتفتح لحد ما الضوء ينزل تحت 0.5% (أقصى 80°)، فالضوء اللي بيطلع برا الـ beam بيوصل لأعلى الحيطة.
- **الحدود:** 4 كشافات بـ texture و6 بظل، لأن كل واحد بياخد texture unit من كارت الشاشة (الحد 16 غالباً).
- **المكتبة المشتركة:** النوع بيشير لـ `ies` و`model` بالـ id. نفس الملف بيتخزن مرة مهما كانت الأنواع اللي بتستخدمه، وأي ملف مفيش حاجة بتستخدمه بيتشال لوحده.

---

## 6. مسار استيراد DWG / DXF

```mermaid
flowchart TB
  file["ملف DWG"]
  dev["dwg-plugin.ts<br/>(وقت التطوير)"]
  php["api-php /convert/dwg<br/>(الموقع الحي)"]
  worker["workers/dwg-convert<br/>Railway + ODA"]
  oda["ODA محلي"]
  cad["cad-analyzer API"]
  dxf["DXF"]
  parse["import/dxf.ts<br/>خطوط وأقواس"]
  lines["wallLines.ts<br/>أي خطوط تصلح حيطان"]
  heal["healGaps.ts<br/>تقفيل الفجوات"]
  rooms["roomsFromLines.ts<br/>مناطق مقفولة = غرف"]
  share["shareWalls.ts<br/>حيطة واحدة مشتركة"]
  doors["doorsFromArcs.ts<br/>ربع دايرة = باب"]
  plan["plan (kernel)"]

  file --> dev
  file --> php
  dev --> oda
  dev --> cad
  php --> worker
  oda --> dxf
  cad -->|"drawData.ts يعيد بناء DXF"| dxf
  worker --> dxf
  dxf --> parse --> lines --> heal --> rooms --> share --> plan
  parse --> doors --> plan
```

---

## 7. الخادم

### 7.1 `apps/api-php` — الـ API الحي (PHP بدون framework)

طلب واحد = إجابة JSON واحدة. الترتيب في كل handler: **مين بيتصل؟ ← مسموح؟ ← المدخلات سليمة؟ ← نفّذ ← جاوب.**

```mermaid
flowchart LR
  idx["index.php"] --> req["Request.php"]
  req --> app["App.php<br/>الـ routes"]
  app --> auth["Auth.php<br/>جلسات + CSRF + tokens + cool-down"]
  app --> guard["PlanGuard.php<br/>شكل وحجم المشروع"]
  app --> store["Store.php<br/>مشاريع + تاريخ"]
  store --> codec["Codec.php<br/>JSON موحد + gzip"]
  store --> db["Db.php<br/>PDO بتعليمات مجهزة"]
  auth --> db
  app --> resp["Response.php<br/>رؤوس الأمان"]
  app --> err["ApiError.php"]
  db --> mysql[("MySQL")]
```

| الملف | مسؤول عن |
|---|---|
| `App.php` | كل الـ routes: `/auth/login`, `/auth/logout`, `/me`, `/workspaces`, `/capabilities`, `/convert/dwg`، ومشاريع البيلدر وتاريخها |
| `Auth.php` | تسجيل الدخول: cookie HttpOnly + رأس CSRF للمتصفح، وtoken (محفوظ كـ hash) للبرامج. بعد 5 فشلات لنفس الإيميل والعنوان في 15 دقيقة يرجع 429 |
| `Store.php` | حفظ بـ compare-and-set (لو الـ base قديم يرجع 409 `stale`)، وتاريخ نسخ، وpaging بـ keyset |
| `PlanGuard.php` | فحص دفاعي: الشكل والحجم والمراجع. الـ kernel في الـ web هو المرجع في الهندسة |
| `Codec.php`, `Ulid.php` | JSON موحد مضغوط، ومعرفات ULID ظاهرة بدل أرقام قاعدة البيانات |

**جداول MySQL (6):**

```mermaid
erDiagram
  hf_users {
    string email UK
  }
  hf_projects {
    bigint id PK
  }
  hf_revisions {
    bigint project_id FK
    int number
  }
  hf_tokens {
    bigint user_id
  }
  hf_login_attempts {
    binary email_hash
  }
  hf_audit {
    bigint user_id "nullable"
  }
  hf_projects ||--o{ hf_revisions : "تاريخ (FK, ON DELETE CASCADE)"
  hf_users ||--o{ hf_projects : "owner_id (بدون FK)"
  hf_users ||--o{ hf_tokens : "user_id (بدون FK)"
  hf_users ||--o{ hf_audit : "user_id (بدون FK)"
```

الـ SQL معلن فيه مفتاح أجنبي واحد بس: `hf_revisions → hf_projects`. باقي العلاقات منطقية في الكود، وعن قصد من غير FK علشان `owner_id` و`user_id` يقدروا يشاوروا على `hf_users` أو على جدول المستخدمين بتاعك. وجدول `hf_login_attempts` بيتسجل بـ hash للإيميل (مش FK) علشان الـ cool-down يشتغل حتى لإيميل مش موجود.

### 7.2 `apps/api` — Laravel 12

Controllers تحت `Api/V1`: `Auth`, `Workspace`, `Project`, `BuilderProject`, `Revision`, `Asset`, `Export`, `ProjectImport`. الخدمات:

| المجلد | الدور |
|---|---|
| `Services/Builder` | مشاريع الـ Environment Builder (`BuilderService`, `PlanGuard`) |
| `Services/Revisions` | محرك النسخ التاريخية (`RevisionService`, `RevisionSql`) |
| `Services/Scene` | ترحيل v1 إلى v2 (`SceneMigrator`)، تحقق (`SceneValidator`)، `JsonPatch`، `SceneCodec` |
| `Jobs/RunExportJob` | تصدير بالـ queue (Redis + Horizon) |
| `Console/Commands` | `hf:install`, `partitions`, `password` |

مخطط قاعدة البيانات الكامل (`database/holoforge_schema.sql`) فيه workspaces وusers وassets وmaterials وfixture_types وprojects وproject_revisions وexport_jobs وغيرها.

### 7.3 `workers/`

| المجلد | الدور | بيتكلم مع |
|---|---|---|
| `dwg-convert` | Flask endpoint بيحول DWG لـ DXF بـ ODA File Converter (على Railway) | `api-php` و`dwg-plugin` |
| `blender-convert` | Dockerfile وسكريبت Blender: GLB ثم FBX ثم إعادة قراءة ومقارنة | `fbx-plugin` (والـ API لاحقاً) |
| `export` | `blender_glb_to_fbx.py` (نسخة السكريبت) | — |

---

## 8. `packages/schema` و`packages/i18n`

| الحزمة | الدور | ملاحظات |
|---|---|---|
| `schema` | `schema/project.v2.schema.json` (JSON Schema)، `migrate.ts` (v1 ← v2 بنفس ترتيب أنواع الكشافات في `SceneMigrator.php`)، `validate.ts` (فحص الشكل بـ **ajv** + قواعد بين الحقول اللي schema مبتعبرش عنها)، `types.ts` | `fixtures/` مشتركة مع اختبارات PHP |
| `i18n` | `locales/en.json` و`ar.json` (415 مفتاح لكل لغة)، و`scripts/check.mjs` | بوابة CI: نفس المفاتيح، لا زيادة، ونفس متغيرات ICU |

---

## 9. المكتبات الخارجية

| المكتبة | بتُستخدم في | ليه |
|---|---|---|
| **three** 0.187 | `views/*`, `export`, `render`, `import/glb` | الرسم، الكاميرات، الأضواء والظلال، قراءة وكتابة GLB |
| **immer** 11 | `state/store.ts`, `lab` | تعديل "في المكان" على نسخة draft مع patches للـ undo/redo بدون نسخ الـ plan |
| **clipper2-js** | `kernel/geometry/clip.ts` | قص ودمج المضلعات (حيطان، تقاطعات، إلصاق) |
| **earcut** | `kernel/mesh.ts` | تحويل مضلع بفتحات لمثلثات |
| **ajv** | `packages/schema` | فحص JSON Schema (اختبارات وتحقق) |
| **vite** 8 | `apps/web` | الـ dev server والبناء، وفيه `dwg-plugin` و`fbx-plugin` ومعمل proxy لـ `/api` |
| **vitest** + **fast-check** | الاختبارات | وحدات واختبارات خصائص للـ kernel |
| Laravel 12, Horizon, Sanctum, Redis | `apps/api` | الـ API البديل، الـ queue، التوكنز |

---

## 10. ملاحظات من القراءة (للتنظيف)

1. **ملفين قدام ميتين:** `apps/web/src/planView.ts` و`apps/web/src/store.ts` (من الخطوة 2 الأولى). مفيش حد بيستوردهم غير بعض، لأن النسخ الحالية في `views/plan2d/` و`state/`. ممكن تتمسح.
2. **مجلد غلط الاسم:** `apps/web/src/{state,views/plan2d,ui}/` (بالأقواس الحرفية، غالباً من brace expansion في shell مش شغال). فاضي، ممكن يتمسح.
3. **دايرة `export ⇄ view3d`:** التصدير بيعتمد على `sceneBuilder` والـ 3D بيعتمد على `orient`/`lights`. أنضف إنك تنقل `orient.ts` و`lights.ts` لمكان مشترك أو تعكس الاتجاه.
4. **`stairs/` و`view3d/` بيعتمدوا على `lab/`:** منطق مختبر Aura متشابك مع الأدوات العامة. لو الـ lab هيفضل منفصل، يستاهل واجهة صغيرة (مثلاً `isLabLevels` و`dimOf` في ملف محايد).
5. **`auraWorld.ts` بـ `// @ts-nocheck`** وحجمه كبير: الـ typecheck مش بيغطيه.
6. **أخطاء typecheck قديمة** في `packages/plan-kernel/test/sun-ies-fixtures.test.ts` (سطر 112 و113). موجودة قبل أي تعديل، والـ build والاختبارات بيعدّوا.
7. **اسم الملف `server/api.ts`** بيقول "Laravel API" في التعليق، لكن الموقع الحي بيكلم `api-php`. العقد واحد فمفيش مشكلة تشغيل، بس التعليق يتحدّث.
8. **نسختين من الـ DB schema** (Laravel وapi-php) لو هتستخدم الاتنين، يستاهل تقرر أي واحد هو المصدر وتوقف الثاني، لأن كل تغيير في الـ plan format لازم يتزامن في 3 أماكن: kernel، `PlanGuard` (PHP)، و`schema`.

---

## 11. فين تدخل لو عايز تغيّر...

| عايز تغيّر | افتح |
|---|---|
| قاعدة هندسية (غرف، حيطان، أبواب) | `packages/plan-kernel/src/rooms.ts`, `edit.ts`, `openings.ts` |
| طريقة الرسم في الـ 3D | `views/view3d/sceneBuilder.ts`, `view3d.ts` |
| شكل ضوء الكشاف على الحيطة | `views/view3d/iesCookie.ts`, `fixtureScene.ts` |
| مكتبة الكشافات والملفات المشتركة | `ui/fixtureManager.ts`, `kernel/fixtures.ts` |
| المشي والتصادم | `kernel/walk.ts` (الفيزياء) و`views/walk/walkView.ts` (الإدخال والرسم) |
| أداة جديدة في المسقط | `tools/` (واجهة `Tool` في `types.ts`)، وتسجيلها في `views/plan2d/planView.ts` وزرار في `ui/chrome.ts` |
| نص عربي/إنجليزي | `packages/i18n/locales/*.json` ثم `node packages/i18n/scripts/check.mjs` |
| الحفظ والدخول | `projects/autosave.ts`, `server/*` ثم `apps/api-php/src/App.php`, `Store.php` |
| استيراد CAD | `import/` (الترتيب في القسم 6) |
| تصدير GLB / Unity | `export/glb.ts`, `export/lights.ts` |
