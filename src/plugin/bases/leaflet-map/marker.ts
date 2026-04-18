import {
	DivIcon,
	divIcon,
	LayerGroup,
	LeafletMouseEvent,
	LeafletMouseEventHandlerFn,
	Map as LeafletMap,
	Marker,
	marker,
} from "leaflet";
import { App, BasesEntry, IconName, TFile, Value } from "obsidian";
import { Constants as C } from "@plugin/constants";
import { MarkerObject } from "@plugin/types";
import { getIconWithDefault, isNonEmptyObject, isNotNull, parseCoordinates } from "@plugin/util";
import { SchemaValidator } from "@plugin/validation/schemaValidators";

interface MarkerEntry extends MarkerObject {
	name: string;
	link: string;
}

function isProperEntry(entry: unknown): entry is { [key: string]: string } {
	if (!isNonEmptyObject(entry)) return false;
	return Object.values(entry).every((property) => typeof property === "string");
}

function parseMarkerFromEntry(entry: unknown, name: string, link: string): MarkerEntry | null {
	if (!isProperEntry(entry)) return null;

	// The POJO cast messes with number properties, repair minZoom before validation
	const fixedPOJO = {
		...entry,
		minZoom: "minZoom" in entry ? parseFloat(entry.minZoom) : undefined,
	};
	if (!SchemaValidator.marker(fixedPOJO)) return null;

	return {
		...fixedPOJO,
		name,
		link,
	};
}

function markersFromEntry(entry: Value | null, file: TFile): MarkerEntry[] | null {
	if (entry === null) return null;

	// ListValue is not iterable and ObjectValue is burdensome
	// Because working with nested Values is horrible, JSON cast to POJO
	// Value converted to string is CSV, even when array, make into a proper array
	let entryString = entry.toString();
	if (!C.regExp.arrayString.test(entryString)) entryString = `[${entryString}]`;

	let markerEntries: unknown;
	try {
		markerEntries = JSON.parse(entryString);
	} catch {
		return null;
	}

	if (!Array.isArray(markerEntries)) return null;
	return markerEntries
		.map((markerEntry) => parseMarkerFromEntry(markerEntry, file.basename, file.path))
		.filter(isNotNull);
}

export class MarkerManager {
	private xmlSerializer: XMLSerializer;

	private mapName: string | undefined;
	private mapMinZoom: number = 0;
	private osmMode: boolean = false;
	private markerEntries: MarkerEntry[] = [];
	// Cache Marker instances by `${entryIndex}:${offset}` so pan/zoom re-renders reuse them
	// instead of destroying and recreating the DOM — which is what produced the blink.
	private markerCache: Map<string, Marker> = new Map();
	private readonly moveHandler: () => void;

	constructor(
		private app: App,
		private map: LeafletMap,
		private markerLayer: LayerGroup,
	) {
		this.xmlSerializer = new XMLSerializer();
		// moveend fires after pan AND zoom, so one handler covers both viewport-driven re-renders
		this.moveHandler = () => this.renderMarkers();
		this.map.on("moveend", this.moveHandler);
	}

	unload(): void {
		this.map.off("moveend", this.moveHandler);
		this.markerLayer.clearLayers();
		this.markerCache.clear();
	}

	updateMarkers(data: { data: BasesEntry[] }): void {
		this.markerEntries = data.data
			.flatMap((entry) => markersFromEntry(entry.getValue("note.marker"), entry.file))
			.filter(isNotNull)
			.filter((entry) => entry.mapName === undefined || entry.mapName === this.mapName);
		// Data changed — cache keys depend on entryIndex so they're now invalid.
		this.markerLayer.clearLayers();
		this.markerCache.clear();
		this.renderMarkers();
	}

	updateSettings(mapName: string | undefined, mapMinZoom: number, osmMode: boolean = false) {
		this.mapName = mapName;
		this.mapMinZoom = mapMinZoom;
		this.osmMode = osmMode;
	}

	// Diff-based re-render: create new markers, reuse existing ones, drop stale ones.
	// Applies minZoom visibility by adding/removing from the layer rather than destroying the
	// marker so the DOM node stays stable across zoom events (no flash).
	private renderMarkers(): void {
		if (!this.mapHasView()) return;

		const offsets = this.computeWorldCopyOffsets();
		const currentZoom = this.map.getZoom();
		const tolerance = 0.00001;
		const neededKeys = new Set<string>();

		this.markerEntries.forEach((entry, entryIndex) => {
			const [lat, lng] = parseCoordinates(entry.coordinates);
			const baseLng = this.osmMode ? this.normalizeLongitude(lng) : lng;
			const markerMinZoom = entry.minZoom ?? this.mapMinZoom;
			const visibleByZoom = currentZoom >= markerMinZoom - tolerance;

			offsets.forEach((offset) => {
				const key = `${entryIndex}:${offset}`;
				neededKeys.add(key);

				let markerItem = this.markerCache.get(key);
				if (!markerItem) {
					markerItem = marker([lat, baseLng + offset], {
						icon: this.buildMarkerIcon(entry.icon, entry.colour),
					})
						.bindTooltip(entry.name)
						.on("click", this.getMarkerOnClick(entry.link));
					this.markerCache.set(key, markerItem);
				}

				const attached = this.markerLayer.hasLayer(markerItem);
				if (visibleByZoom && !attached) this.markerLayer.addLayer(markerItem);
				else if (!visibleByZoom && attached) this.markerLayer.removeLayer(markerItem);
			});
		});

		this.markerCache.forEach((markerItem, key) => {
			if (neededKeys.has(key)) return;
			this.markerLayer.removeLayer(markerItem);
			this.markerCache.delete(key);
		});
	}

	// Leaflet throws on getBounds()/getZoom() before setView has been called; moveend also fires
	// before the initial view is set in some flows, so guard all pre-view access here.
	private mapHasView(): boolean {
		try {
			this.map.getCenter();
			return true;
		} catch {
			return false;
		}
	}

	// Folds any longitude into [-180, 180) so the offset grid stays aligned with Leaflet's
	// canonical world even when users write lng > 180.
	private normalizeLongitude(lng: number): number {
		return (((lng + 180) % 360) + 360) % 360 - 180;
	}

	private computeWorldCopyOffsets(): number[] {
		if (!this.osmMode) return [0];

		const bounds = this.map.getBounds();
		const first = Math.floor((bounds.getWest() + 180) / 360) - 1;
		const last = Math.floor((bounds.getEast() + 180) / 360) + 1;
		const offsets: number[] = [];
		for (let n = first; n <= last; n++) offsets.push(n * 360);
		return offsets;
	}

	private buildMarkerIcon(iconId: IconName | undefined, colour: string | undefined): DivIcon {
		const innerIcon = getIconWithDefault(iconId);
		innerIcon.addClass("leaflet-marker-inner-icon");

		return divIcon({
			className: "leaflet-marker-icon",
			html: `
				<svg class="leaflet-marker-pin" style="fill:${colour ?? C.marker.defaultColour}" viewBox="0 0 32 48">
					<path d="m32,19c0,12 -12,24 -16,29c-4,-5 -16,-16 -16,-29a16,19 0 0 1 32,0"/>
				</svg>
				${this.xmlSerializer.serializeToString(innerIcon)}
			`,
			iconSize: [32, 48],
			iconAnchor: [16, 48],
			tooltipAnchor: [17, -30],
		});
	}

	private getMarkerOnClick(url: string): LeafletMouseEventHandlerFn {
		return (_event: LeafletMouseEvent) => {
			void this.app.workspace.openLinkText("", url);
		};
	}
}
