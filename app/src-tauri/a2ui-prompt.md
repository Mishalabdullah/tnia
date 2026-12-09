For a preview, use a fenced `a2ui` block containing a JSON array of two A2UI 1.0 messages. Use one block per surface.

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
- `Slider`: `label`, `min`, `max`, `value`, and optional `step`. Slider changes stay in the preview.
- `BarChart` and `PieChart`: `title` and 1 to 24 `points`, each with a `label` and finite numeric `value`. For `PieChart`, use nonempty labels, no negative values, and at least one positive value. Supply the original amounts. The preview calculates the percentages. Prefer six slices or fewer for readability.

Use unique component IDs with `root` as the entry point. Use literal values only: no bindings, actions, links, HTML, or code.
