# Контракт ИИ-Агента и Архитектурный Гайд (DeBuilder CAD/CAPP Studio)

> **Стандарт**: `Storytold (L0–L5) + BMAD + ECC`  
> **Назначение**: Навигация по коду, реестр команд `Everything is a Command`, запуск Headless-оракула и правила работы с палитрой DeBuilder.

---

## 1. Архитектурные слои (`src/l0_math` .. `src/l5_ui`)

Любое изменение обязано соблюдать строгую однонаправленность зависимостей (`L5 -> L4 -> L3 -> L2 -> L1 -> L0`). Проверка выполняется скриптом `node tests/layers_check.js`.

| Слой | Директория | Ответственность |
| :--- | :--- | :--- |
| **L0** | [`src/l0_math/index.js`](file:///d:/AI_Workspace/01_Projects/DeBuilder/src/l0_math/index.js) | Векторы `Vec2`/`Vec3`, `AABB3`, справочник конструкционных материалов `MATERIALS_DB`, точная метрология `computeSolidMetrology` (BBox, объём, площадь, масса, отверстия). |
| **L1** | [`src/l1_codecs/index.js`](file:///d:/AI_Workspace/01_Projects/DeBuilder/src/l1_codecs/index.js) | Промышленные парсеры и экспортеры: `parseDXF`, `exportDXF`, `parseSTEP` (ISO 10303-21 AP203/AP214), `parseSTL`, `parseOBJ`. |
| **L2** | [`src/l2_document/index.js`](file:///d:/AI_Workspace/01_Projects/DeBuilder/src/l2_document/index.js) | Чистая модель документа `CADDocument` (эскизы, дерево фич, B-Rep тела, сопряжения `mates`, генератор маршрутных карт техпроцесса `buildPartCAPPRoute`). |
| **L3** | [`src/l3_engine/index.js`](file:///d:/AI_Workspace/01_Projects/DeBuilder/src/l3_engine/index.js) | Реестр команд `CommandSession`, `Undo/Redo`, привязки `findOSnapPoint`, решатель ограничений `solveSketchConstraints`, кинематика и коллизии `solveAssemblyMatesAndCollisions`, парсер ТЗ `executeNaturalLanguagePrompt`. |
| **L4** | [`src/l4_render/index.js`](file:///d:/AI_Workspace/01_Projects/DeBuilder/src/l4_render/index.js) | Детерминированный эталонный вычислитель `evaluateSceneCPUOracle` (для тестов без GPU) и генератор 3D B-Rep дескрипторов `buildBRepRenderDescriptor`. |
| **L5** | [`src/l5_ui/index.js`](file:///d:/AI_Workspace/01_Projects/DeBuilder/src/l5_ui/index.js) & [`index.html`](file:///d:/AI_Workspace/01_Projects/DeBuilder/index.html) | Палитра `DEBUILDER_PALETTE`, контекстные HUD-ручки `buildContextualHUDActions`, мост управления `DeBuilderControlBridge` (Headless + Live Bridge в `window.DeBuilderSession`). |

---

## 2. Единый реестр команд (`Everything is a Command`)

В браузере (`window.DeBuilderSession.execute(commandId, params)`) и в Node.js (`session.execute(commandId, params)`) доступен идентичный набор команд:

- **2D Скетчер и Ограничения**:
  - `sketch.create` (`{ plane: 'XY'|'XZ'|'YZ', name }`)
  - `sketch.add_line` (`{ sketchId, x1, y1, x2, y2 }`)
  - `sketch.add_rect` (`{ sketchId, x, y, widthMm, heightMm }`)
  - `sketch.add_circle` (`{ sketchId, cx, cy, diameterMm }`)
  - `sketch.osnap` (`{ sketchId, x, y, radiusMm }`)
  - `sketch.constrain` (`{ sketchId, type, entityId, widthMm, heightMm, diameterMm }`)
- **3D Твердотельное моделирование (B-Rep Features)**:
  - `solid.extrude` (`{ sketchId, name, lengthMm, widthMm, depthMm, materialId, bendAngleDeg }`)
  - `solid.cut` (`{ solidId, diameterMm, depthMm }`)
  - `solid.revolve` (`{ name, outerRadiusMm, innerRadiusMm, heightMm, angleDeg, materialId }`)
  - `solid.hole` (`{ solidId, diameterMm, depthMm, x, y }`)
  - `solid.fillet` (`{ solidId, filletMm }`)
  - `solid.chamfer` (`{ solidId, chamferMm }`)
- **Кодеки и `2D -> 3D`**:
  - `cad.import_dxf_to_3d` (`{ dxfText, thicknessMm, name, materialId }`)
  - `cad.export_dxf` (`{ solidId }`)
  - `cad.import_step` (`{ stepText, materialId, name }`)
  - `cad.import_stl` (`{ stlText, materialId, name }`)
  - `cad.import_obj` (`{ objText, materialId, name }`)
  - `cad.section_plane` (`{ enabled, axis, offsetMm }`)
- **Кинематика, Сопряжения и CAPP**:
  - `mate.add` (`{ type: 'coincident'|'concentric'|'distance'|'parallel'|'revolute'|'slider', partAId, partBId, axis, distanceMm }`)
  - `mate.solve_kinematics` (`{}`)
  - `capp.generate_route` (`{ solidId }`)
  - `ai.prompt` (`{ prompt }`)

---

## 3. Команды валидации и тестирования

Перед завершением любой задачи запустите полный конвейер проверок:

```powershell
npm test
```

Конвейер выполняет:
1. `node tests/layers_check.js` — проверка чистоты графа зависимостей `L0 -> L5`.
2. `node tests/cad_capp_oracle.test.js` — детерминированные тесты CPU-оракула (метрология, парсеры DXF/STEP/STL/OBJ, OSNAP, решатель ограничений, сопряжения, коллизии, CAPP и ИИ-технолог).
3. `node tests/automated_suite.js` — проверка целостности `index.html`, палитры, 3 языков локализации (`RU`, `EN`, `PL`) и интеграции CAD/CAPP-движка.
