export const OsmConstants = {
	tiles: {
		light: "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
		dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
	},
	attribution:
		'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
	zoom: {
		min: 0,
		max: 19,
	},
	startCoordinate: "startCoordinate",
} as const;

export type TileTheme = "auto" | "light" | "dark";
