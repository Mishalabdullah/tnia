import { For, Match, Switch, createMemo, createSignal, onMount } from "solid-js";
import ChatMarkdown from "./ChatMarkdown";
import Icon from "./Icon";
import { bindingKey, dataKey, finite, readData, readResult, record } from "./a2uiValues";
import type { ResultText, SurfaceData } from "./a2uiValues";
import { messageFences } from "./messageFences";
import { artifactFence, parseArtifactOffer, type ArtifactOffer } from "./documents/artifactOffer";

type Point = { label: string; value: number };
type Chart = { title: string; points: Point[] };
type Slider = { kind: "Slider"; label: string; min: number; max: number; value: number; step: number; key?: string };
type Node =
  | { kind: "Column" | "Row"; children: Node[] }
  | { kind: "Card"; child: Node }
  | { kind: "Text"; text: string }
  | { kind: "Result"; text: ResultText }
  | Slider
  | ({ kind: "BarChart" | "PieChart" } & Chart);

type Surface = { root: Node; initialData: SurfaceData };
type Part = { kind: "text"; text: string } | { kind: "surface"; surface: Surface } | { kind: "invalid" }
  | { kind: "artifact"; offer: ArtifactOffer; ordinal: number };
type OpenArtifact = (offer: ArtifactOffer, ordinal: number, trigger: HTMLButtonElement) => void;

function parseSurface(source: string): Surface | undefined {
  if (source.length > 32_768) return;
  let messages: unknown;
  try {
    messages = JSON.parse(source);
  } catch {
    return;
  }
  if (!Array.isArray(messages) || messages.length < 2 || messages.length > 16) return;
  const [create, ...updates]: unknown[] = messages;
  if (!record(create) || create.version !== "1.0") return;
  const { createSurface } = create;
  if (!record(createSurface) || createSurface.catalogId !== "urn:tnia:a2ui:chat:1"
    || typeof createSurface.surfaceId !== "string" || !createSurface.surfaceId) return;

  let data = readData(createSurface.dataModel === undefined ? {} : createSurface.dataModel);
  if (!data) return;
  let components: unknown;
  for (const message of updates) {
    if (!record(message) || message.version !== "1.0" || Object.keys(message).length !== 2) return;
    if (record(message.updateComponents) && message.updateComponents.surfaceId === createSurface.surfaceId) {
      if (components !== undefined) return;
      components = message.updateComponents.components;
    } else if (record(message.updateDataModel) && message.updateDataModel.surfaceId === createSurface.surfaceId) {
      const { path, value } = message.updateDataModel;
      if (path === undefined || path === "/") {
        data = readData(value);
        if (!data) return;
      } else {
        const key = dataKey(path);
        if (key === undefined) return;
        if (value === null) data.delete(key);
        else if (finite(value) && (data.size < 64 || data.has(key))) data.set(key, value);
        else return;
      }
    } else {
      return;
    }
  }
  const initialData = data;
  if (!Array.isArray(components) || components.length > 64) return;
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of components) {
    if (!record(item) || typeof item.id !== "string" || !item.id || byId.has(item.id)
      || (item["@catalogId"] !== undefined && item["@catalogId"] !== createSurface.catalogId)
      || item.action !== undefined || item["@checks"] !== undefined) return;
    byId.set(item.id, item);
  }

  // A surface is a tree. Reject cycles, repeated children, and overly deep layouts.
  const visited = new Set<string>();
  const inputKeys = new Set<string>();
  function read(id: unknown, depth: number): Node | undefined {
    if (typeof id !== "string" || depth > 8 || visited.has(id)) return;
    const item = byId.get(id);
    if (!item) return;
    visited.add(id);

    switch (item.component) {
      case "Row":
      case "Column": {
        if (!Array.isArray(item.children) || item.children.length > 64) return;
        const children: Node[] = [];
        for (const childId of item.children) {
          const child = read(childId, depth + 1);
          if (!child) return;
          children.push(child);
        }
        return { kind: item.component, children };
      }
      case "Card": {
        const child = read(item.child, depth + 1);
        if (child) return { kind: "Card", child };
        return;
      }
      case "Text": {
        if (typeof item.text === "string") return { kind: "Text", text: item.text };
        const text = readResult(item.text, initialData);
        if (text) return { kind: "Result", text };
        return;
      }
      case "Slider": {
        const { label, min, max, step = 1 } = item;
        const key = bindingKey(item.value, initialData);
        const value = key === undefined ? item.value : initialData.get(key);
        if (key !== undefined && inputKeys.has(key)) return;
        if (typeof label === "string" && label.trim() && finite(min) && finite(max)
          && finite(max - min) && max > min && finite(value) && value >= min && value <= max
          && finite(step) && step > 0) {
          if (key !== undefined) inputKeys.add(key);
          return { kind: "Slider", label, min, max, value, step, key };
        }
        return;
      }
      case "BarChart":
      case "PieChart": {
        const limit = item.component === "PieChart" ? pieColors.length : 24;
        if (typeof item.title !== "string" || !item.title.trim() || !Array.isArray(item.points)
          || !item.points.length || item.points.length > limit) return;
        const points: Point[] = [];
        for (const point of item.points) {
          if (!record(point) || typeof point.label !== "string" || !finite(point.value)) return;
          if (item.component === "PieChart" && (!point.label.trim() || point.value < 0)) return;
          points.push({ label: point.label, value: point.value });
        }
        if (item.component === "PieChart" && !points.some(({ value }) => value > 0)) return;
        return { kind: item.component, title: item.title, points };
      }
    }
  }

  const root = read("root", 0);
  if (root && visited.size === byId.size) return { root, initialData };
}

function splitMessage(text: string, streaming: boolean, offers: boolean): Part[] {
  const parts: Part[] = [];
  let offset = 0;
  for (const fence of messageFences(text)) {
    const preview = fence.marker === "```" && fence.info === "a2ui";
    let part: Part | undefined;
    if (preview && (streaming || fence.close)) {
      const surface = !streaming && fence.close ? parseSurface(text.slice(fence.content, fence.close.start)) : undefined;
      part = streaming ? { kind: "text", text: "Preparing interactive preview…" }
        : surface ? { kind: "surface", surface } : { kind: "invalid" };
    } else if (fence.info === artifactFence) {
      if (streaming) {
        part = { kind: "text", text: "Preparing artifact…" };
      } else if (offers && fence.close) {
        const offer = parseArtifactOffer(text.slice(fence.content, fence.close.start), fence.ordinal);
        if (offer) part = { kind: "artifact", offer, ordinal: fence.ordinal };
      }
    }
    if (!part) continue;
    if (fence.start > offset) parts.push({ kind: "text", text: text.slice(offset, fence.start) });
    parts.push(part);
    offset = fence.close?.end ?? text.length;
  }
  if (offset < text.length) parts.push({ kind: "text", text: text.slice(offset) });
  return parts;
}

type SurfaceState = {
  data: () => SurfaceData;
  set: (key: string, value: number) => void;
};

function RangeControl(props: { slider: Slider; state: SurfaceState }) {
  const { key } = props.slider;
  const [localValue, setLocalValue] = createSignal(props.slider.value);
  const value = () => key === undefined ? localValue() : props.state.data().get(key) ?? props.slider.value;
  const update = (number: number) => {
    if (!finite(number)) return;
    if (key === undefined) setLocalValue(number);
    else props.state.set(key, number);
  };
  let input!: HTMLInputElement;
  onMount(() => update(input.valueAsNumber));
  return (
    <label class="a2ui-slider">
      <span>{props.slider.label} <output>{value()}</output></span>
      <input ref={input} type="range" min={props.slider.min} max={props.slider.max} step={props.slider.step}
        value={value()} aria-label={props.slider.label}
        onInput={(event) => update(event.currentTarget.valueAsNumber)} />
    </label>
  );
}

function BarChart(props: Chart) {
  const bounds = createMemo(() => {
    const scale = Math.max(...props.points.map(({ value }) => Math.abs(value))) || 1;
    const values = props.points.map(({ value }) => value / scale);
    const minimum = Math.min(0, ...values);
    const span = Math.max(0, ...values) - minimum || 1;
    return { scale, minimum, span };
  });
  const position = (value: number) => {
    const { scale, minimum, span } = bounds();
    return (value / scale - minimum) / span * 100;
  };
  return (
    <figure class="a2ui-chart a2ui-bar-chart">
      <figcaption>{props.title}</figcaption>
      <ul role="list">
        <For each={props.points}>{(point) =>
          <li>
            <span>{point.label}</span>
            <span class="a2ui-chart-value">{point.value}</span>
            <span class="a2ui-bar-track" aria-hidden="true">
              <span class="a2ui-bar" style={{
                left: `${Math.min(position(0), position(point.value))}%`,
                width: `${Math.abs(position(point.value) - position(0))}%`,
              }} />
              <span class="a2ui-bar-zero" style={{ left: `${position(0)}%` }} />
            </span>
          </li>
        }</For>
      </ul>
    </figure>
  );
}

const pieColors = [
  "#8ab4f8", "#73d5c2", "#f8b97a", "#c6a1f0", "#ec8eac", "#c6d875",
  "#437ad9", "#299f96", "#ca8038", "#9667ce", "#cd6284", "#889d35",
  "#a2c9ff", "#9ae9d6", "#ffcf9c", "#e1baff", "#ffb2c6", "#e3ed96",
  "#5b92bc", "#4dbd9d", "#e39c58", "#aa83b8", "#dc788f", "#a3bf53",
];
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });

function PieChart(props: Chart) {
  const slices = createMemo(() => {
    // Normalize before adding so finite input values cannot overflow the total.
    const scale = Math.max(...props.points.map(({ value }) => value));
    const weights = props.points.map(({ value }) => value / scale);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    let cumulative = 0;
    return props.points.map((point, index) => {
      const weight = weights[index];
      const start = cumulative / total * 100;
      cumulative += weight;
      return {
        ...point,
        share: weight / total,
        start,
        end: cumulative / total * 100,
        color: pieColors[index],
      };
    });
  });
  const gradient = () => `conic-gradient(${slices().map(({ color, start, end }) =>
    `${color} ${start}%, ${color} ${end}%`).join(", ")})`;
  return (
    <figure class="a2ui-chart">
      <figcaption>{props.title}</figcaption>
      <div class="a2ui-pie-layout">
        <div class="a2ui-pie" aria-hidden="true" style={{ "background-image": gradient() }} />
        <ul class="a2ui-pie-legend" role="list">
          <For each={slices()}>{(slice) =>
            <li>
              <span class="a2ui-pie-key" aria-hidden="true" style={{ "background-color": slice.color }} />
              <span>{slice.label}</span>
              <span class="a2ui-chart-value">
                {slice.value} <span>({slice.value > 0 && slice.share < 0.001 ? `<${percent.format(0.001)}` : percent.format(slice.share)})</span>
              </span>
            </li>
          }</For>
        </ul>
      </div>
    </figure>
  );
}

function Widget({ node, state }: { node: Node; state: SurfaceState }) {
  switch (node.kind) {
    case "Column":
    case "Row":
      return <div class={`a2ui-${node.kind.toLowerCase()}`}><For each={node.children}>{(child) => <Widget node={child} state={state} />}</For></div>;
    case "Card":
      return <div class="a2ui-card"><Widget node={node.child} state={state} /></div>;
    case "Text":
      return <div>{node.text}</div>;
    case "Result":
      return <output class="a2ui-result">{node.text(state.data())}</output>;
    case "Slider":
      return <RangeControl slider={node} state={state} />;
    case "BarChart":
      return <BarChart title={node.title} points={node.points} />;
    case "PieChart":
      return <PieChart title={node.title} points={node.points} />;
  }
}

function Preview({ surface }: { surface: Surface }) {
  const [data, setData] = createSignal(surface.initialData);
  const state: SurfaceState = {
    data,
    set: (key, value) => setData((current) =>
      current.get(key) === value ? current : new Map(current).set(key, value)),
  };
  return <div class="a2ui-surface"><Widget node={surface.root} state={state} /></div>;
}

export default function A2uiMessage(props: { text: string; streaming?: boolean; onOpenArtifact?: OpenArtifact }) {
  const parts = createMemo(() => splitMessage(props.text, props.streaming ?? false, Boolean(props.onOpenArtifact)));
  return <For each={parts()}>{(part) =>
    <Switch>
      <Match when={part.kind === "text" && part.text}>
        {(text) => <ChatMarkdown text={text()} />}
      </Match>
      <Match when={part.kind === "surface" && part.surface}>
        {(surface) => <Preview surface={surface()} />}
      </Match>
      <Match when={part.kind === "artifact" && part}>
        {(artifact) => <button class="artifact-offer" type="button"
          onClick={(event) => props.onOpenArtifact?.(artifact().offer, artifact().ordinal, event.currentTarget)}>
          <Icon name={artifact().offer.kind === "html" ? "code" : "book"} />
          <span><strong>{artifact().offer.title}</strong>
            <small>{artifact().offer.kind === "html" ? "Open HTML artifact" : "Open Word draft"}</small></span>
        </button>}
      </Match>
      <Match when={part.kind === "invalid"}><div class="message-text">This interactive preview could not be displayed.</div></Match>
    </Switch>
  }</For>;
}
