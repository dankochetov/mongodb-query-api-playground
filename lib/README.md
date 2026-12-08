# lib

The helper code and the types behind the files of the playground. You do not need to edit them.

| File | Content |
| --- | --- |
| `schema-core.ts`, `schema-mix.ts` | The schema: `collection()`, the field functions (`string()`, `int()`, `object()`, `array()`), and the inferred document types |
| `syntax-core.ts` | An earlier form of the schema core. `step-update.ts` uses one type of it |
| `refs.ts` | Field references, built from the shape of a collection |
| `step-filter.ts`, `step-update.ts`, `step-api.ts` | The types of filters, projections, sorts and updates. A dot path is completed one segment at a time |
| `pipeline.ts`, `pipeline-api.ts` | The types of aggregation pipelines: each stage is checked against the documents that the stage before it gives |
| `mql.ts` | `find`, `updateOne` and `aggregate` with plain MongoDB objects |
| `chain.ts` | The same calls with chain methods: `project`, `sort`, `limit`, and one method for each pipeline stage |
| `functions.ts` | Operator functions over field references |
| `methods.ts` | `$` methods on field references |
| `paths.ts` | Path strings with operator methods on the query |
