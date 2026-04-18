import { describe, expect, test } from "vitest";
import { OsmConstants } from "@plugin/osm/constants";
import { resolveTileUrl } from "@plugin/osm/themeResolver";

describe("resolveTileUrl", () => {
	describe("priority: explicit URL beats everything", () => {
		test("uses explicit URL when provided", () => {
			expect(resolveTileUrl("https://example.com/{z}/{x}/{y}.png", "", "auto", "light")).toBe(
				"https://example.com/{z}/{x}/{y}.png",
			);
		});

		test("explicit URL wins even over fallback", () => {
			expect(
				resolveTileUrl(
					"https://explicit.com/{z}/{x}/{y}.png",
					"https://fallback.com/{z}/{x}/{y}.png",
					"dark",
					"dark",
				),
			).toBe("https://explicit.com/{z}/{x}/{y}.png");
		});
	});

	describe("priority: fallback URL when no explicit", () => {
		test("uses fallback when explicit is undefined", () => {
			expect(
				resolveTileUrl(undefined, "https://fallback.com/{z}/{x}/{y}.png", "auto", "light"),
			).toBe("https://fallback.com/{z}/{x}/{y}.png");
		});

		test("uses fallback when explicit is empty string", () => {
			expect(resolveTileUrl("", "https://fallback.com/{z}/{x}/{y}.png", "auto", "light")).toBe(
				"https://fallback.com/{z}/{x}/{y}.png",
			);
		});
	});

	describe("priority: CARTO theme when no explicit or fallback", () => {
		test("returns CARTO light for tileTheme=light", () => {
			expect(resolveTileUrl(undefined, undefined, "light", "dark")).toBe(OsmConstants.tiles.light);
		});

		test("returns CARTO dark for tileTheme=dark", () => {
			expect(resolveTileUrl(undefined, undefined, "dark", "light")).toBe(OsmConstants.tiles.dark);
		});

		test("auto follows detected light theme", () => {
			expect(resolveTileUrl(undefined, undefined, "auto", "light")).toBe(OsmConstants.tiles.light);
		});

		test("auto follows detected dark theme", () => {
			expect(resolveTileUrl(undefined, undefined, "auto", "dark")).toBe(OsmConstants.tiles.dark);
		});

		test("empty strings treated as no fallback", () => {
			expect(resolveTileUrl("", "", "light", "light")).toBe(OsmConstants.tiles.light);
		});
	});
});
