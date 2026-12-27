import { h } from "vue";
const paths = {
  print: "M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1",
  board: "M4 3h16v18H4z M8 7h5v5H8z M16 8h1 M8 16h1m3 0h1m3 0h1",
  expand: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  close: "M6 6l12 12M18 6 6 18",
  down: "m6 9 6 6 6-6",
  reset: "M4 4v6h6M4 10a8 8 0 1 1 1 7",
  front: "m3 9 9-5 9 5-9 5zM3 13l9 5 9-5",
  back: "M3 10l9-5 9 5M3 14l9-5 9 5-9 5z",
  layers: "m3 7 9-4 9 4-9 4z M3 12l9 4 9-4M3 17l9 4 9-4",
  sliders:
    "M3 7h4m4 0h10M3 17h10m4 0h4 M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  fit: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5M9 9h6v6H9z",
  focus:
    "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M11 12h2",
  pointer: "M5 3l15 9-7 1 4 7-3 1-4-7-5 5z",
  chip: "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3",
  alert: "M12 3 2 21h20zM12 10v4m0 3v.1",
};
export const Icon = ({ name }) =>
  h(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: 18,
      height: 18,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": 1.8,
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
    },
    h("path", { d: paths[name] }),
  );
