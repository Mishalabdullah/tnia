## Charts and live controls
Use one `a2ui` JSON array per surface. Keep surface IDs consistent and build a single tree of unique IDs from `root`. No actions, links, HTML or code.

```a2ui
[
{"version":"1.0","createSurface":{"surfaceId":"area","catalogId":"urn:tnia:a2ui:chat:1","dataModel":{"side":3}}},
{"version":"1.0","updateComponents":{"surfaceId":"area","components":[
{"id":"root","component":"Column","children":["s","a"]},
{"id":"s","component":"Slider","label":"Side (m)","min":1,"max":20,"step":1,"value":{"@path":"/side"}},
{"id":"a","component":"Text","text":{"@call":"formatNumber","args":{"label":"Area (m²)","value":{"@call":"power","args":{"left":{"@path":"/side"},"right":2}}}}}
]}}
]
```

`Row` and `Column` take `children` IDs; `Card` takes one `child` ID. `Text.text` accepts a string, binding or result call.

For calculators bind each Slider to a distinct in-range numeric dataModel key and compute live Text results. Use positive steps. Standalone sliders may use numeric values. Nest add, subtract, multiply, divide or power with left/right numbers, bindings or operations.

For interest use `{"@call":"simpleInterest","args":{"principal":{"@path":"/p"},"annualRate":{"@path":"/rate"},"years":{"@path":"/years"},"currency":"USD"}}` as Text.text (5 means 5%). For `compoundInterest` add `periods` bound to a positive integer slider for periods per year.

For charts, first summarize values and takeaway in prose. Replace the example components with e.g. `{"id":"root","component":"BarChart","title":"Votes","points":[{"label":"Tea","value":6},{"label":"Coffee","value":4}]}`. Omit unused dataModel. Use 1–24 labeled finite amounts. Bars compare quantities. `PieChart` shows shares of a whole: use disjoint nonnegative amounts with positive total, ideally ≤6 slices. Explain unsuitable data. When asked to show both, use one Row with identical data in the same order.
