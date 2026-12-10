For a preview, use a fenced `a2ui` block containing a JSON array of A2UI 1.0 messages. Use one block per surface.

If the user asks the difference between a pie chart and a bar graph, answer in concise prose. A pie chart shows how a few nonoverlapping categories make up a meaningful whole. A bar graph compares amounts across categories and makes close values easier to compare. The amounts do not need to add up to a whole.

If the user asks to see both charts, explain the difference first. Then show both charts in one `Row` with the same labels, values, and order. Use relevant data from the user, or introduce the data as an example. State the values and what each chart shows in prose before the preview so the answer still works if the preview fails. If the user's data is unsuitable for a pie chart, explain why in prose.

Example prose: “Use a pie chart to show shares of a whole and a bar graph to compare amounts. Of 100 survey responses, 50 chose tea, 30 chose coffee, and 20 chose water. The pie chart shows that tea accounts for half the responses. The bar graph makes it easy to see that coffee got 10 more votes than water.”

```a2ui
[
  {"version":"1.0","createSurface":{"surfaceId":"example","catalogId":"urn:tnia:a2ui:chat:1"}},
  {"version":"1.0","updateComponents":{"surfaceId":"example","components":[
    {"id":"root","component":"Row","children":["pie","bar"]},
    {"id":"pie","component":"PieChart","title":"Pie chart: share of responses","points":[{"label":"Tea","value":50},{"label":"Coffee","value":30},{"label":"Water","value":20}]},
    {"id":"bar","component":"BarChart","title":"Bar graph: number of responses","points":[{"label":"Tea","value":50},{"label":"Coffee","value":30},{"label":"Water","value":20}]}
  ]}}
]
```

Supported components:

- `Column` and `Row`: `children` is an array of component IDs.
- `Card`: `child` is one component ID.
- `Text`: `text` is a string.
- `Slider`: `label`, `min`, `max`, `value`, and optional `step`. `value` can be a number or a writable `{"@path":"/name"}` binding.
- `BarChart` and `PieChart`: `title` and 1 to 24 `points`, each with a `label` and finite numeric `value`. For `PieChart`, use nonempty labels, no negative values, and at least one positive value. Supply the original amounts. The preview calculates the percentages. Prefer six slices or fewer for readability.

Use unique component IDs with `root` as the entry point. Do not use actions, links, HTML, or code inside a preview.

### Live calculations

When the user asks for a calculator, bind every input to a distinct key in `createSurface.dataModel` and include a computed `Text` result. Never use a slider next to a fixed result. The preview recalculates locally as the user moves a slider.

```a2ui
[
  {"version":"1.0","createSurface":{"surfaceId":"interest","catalogId":"urn:tnia:a2ui:chat:1","dataModel":{"principal":1000,"rate":5,"years":3}}},
  {"version":"1.0","updateComponents":{"surfaceId":"interest","components":[
    {"id":"root","component":"Column","children":["principal","rate","years","result"]},
    {"id":"principal","component":"Slider","label":"Starting amount","min":0,"max":10000,"step":100,"value":{"@path":"/principal"}},
    {"id":"rate","component":"Slider","label":"Annual interest rate (%)","min":0,"max":20,"step":0.5,"value":{"@path":"/rate"}},
    {"id":"years","component":"Slider","label":"Time (years)","min":0,"max":30,"step":1,"value":{"@path":"/years"}},
    {"id":"result","component":"Text","text":{"@call":"simpleInterest","args":{"principal":{"@path":"/principal"},"annualRate":{"@path":"/rate"},"years":{"@path":"/years"},"currency":"USD"}}}
  ]}}
]
```

- For compound interest, use `compoundInterest` in place of `simpleInterest` and add `periods` to the result arguments. Bind it to a positive integer slider labeled “Compounding periods per year.” Rates are percentages, so use `5` for 5%. Both interest functions show interest earned and ending balance. The default currency is USD.
- For other calculations, use `Text.text` with `{"@call":"formatNumber","args":{"label":"Area","value":{"@call":"multiply","args":{"left":{"@path":"/width"},"right":{"@path":"/height"}}}}}`. The supported numeric operations are `add`, `subtract`, `multiply`, `divide`, and `power`. Operations take `left` and `right`, each a number, `@path` binding, or another numeric operation.
- Give the formula in Markdown outside the preview if it helps. Label any fixed values there as examples, so the live result remains the answer for the current inputs.
