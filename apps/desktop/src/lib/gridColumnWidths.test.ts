import { describe, expect, test } from "bun:test";
import {
  CELL_PADDING_X,
  cellTextUnits,
  estimateColumnWidths,
  headerWidth,
} from "./gridColumnWidths";
import { gridMetrics } from "./gridMetrics";
import { SET_COLUMN_DEFAULT } from "./pendingChanges";

const CHAR = 7;
const { typeCharWidth } = gridMetrics(12);
const column = (name: string, extra: Record<string, unknown> = {}) =>
  ({ name, type: "text", ...extra }) as any;

describe("cellTextUnits", () => {
  test("counts ASCII as one unit per character", () => {
    expect(cellTextUnits("hello")).toBe(5);
    expect(cellTextUnits("")).toBe(0);
  });

  test("counts wide (CJK/emoji) characters as two units", () => {
    expect(cellTextUnits("日本")).toBe(4);
    expect(cellTextUnits("a😀")).toBe(3);
  });
});

describe("estimateColumnWidths", () => {
  const opts = { charWidth: CHAR, typeCharWidth, pending: [] as any[] };

  test("a column is as wide as its widest cell", () => {
    const widths = estimateColumnWidths(
      [column("a")],
      [{ a: "x" }, { a: "x".repeat(40) }, { a: "xx" }],
      opts,
    );
    expect(widths[0]).toBeGreaterThanOrEqual(40 * CHAR + CELL_PADDING_X);
    expect(widths[0]).toBeLessThan(40 * CHAR + CELL_PADDING_X + 80);
  });

  test("the header can be wider than every cell", () => {
    const [w] = estimateColumnWidths(
      [column("a_very_long_column_name")],
      [{ a_very_long_column_name: 1 }],
      opts,
    );
    expect(w).toBeGreaterThanOrEqual(23 * CHAR + CELL_PADDING_X);
  });

  test("widths grow monotonically with content and never shrink below padding", () => {
    const [narrow] = estimateColumnWidths([column("a")], [{ a: "1" }], opts);
    const [wide] = estimateColumnWidths([column("a")], [{ a: "1".repeat(30) }], opts);
    expect(wide).toBeGreaterThan(narrow);
    expect(narrow).toBeGreaterThan(CELL_PADDING_X);
  });

  test("null, boolean, default and json cells get a sane width", () => {
    const cols = [column("n"), column("b"), column("d"), column("j")];
    const widths = estimateColumnWidths(
      cols,
      [{ n: null, b: true, d: SET_COLUMN_DEFAULT, j: { a: 1 } }],
      opts,
    );
    for (const w of widths) expect(w).toBeGreaterThan(CELL_PADDING_X);
    // the json preview button is wider than a boolean badge
    expect(widths[3]).toBeGreaterThan(widths[1]);
  });

  test("foreign-key columns reserve room for the lookup button", () => {
    const fk = { targetTable: "t", targetColumn: "id" };
    const rows = [{ a: "abcde" }];
    const [plain] = estimateColumnWidths([column("a")], rows, opts);
    const [withFk] = estimateColumnWidths(
      [column("a", { foreignKey: fk })],
      rows,
      opts,
    );
    expect(withFk).toBeGreaterThan(plain);
  });

  test("pending updates widen the column to fit the new value", () => {
    const [before] = estimateColumnWidths([column("a")], [{ a: "x", id: 1 }], opts);
    const [after] = estimateColumnWidths([column("a")], [{ a: "x", id: 1 }], {
      ...opts,
      pending: [{ columnName: "a", newValue: "y".repeat(50) }],
    });
    expect(after).toBeGreaterThan(before);
  });

  test("scales to many columns and rows quickly", () => {
    const cols = Array.from({ length: 100 }, (_, i) => column(`c${i}`));
    const rows = Array.from({ length: 1000 }, (_, r) =>
      Object.fromEntries(cols.map((c, i) => [c.name, `v${r}-${i}`])),
    );
    const t0 = performance.now();
    const widths = estimateColumnWidths(cols, rows, opts);
    expect(widths).toHaveLength(100);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  test("measures the text the codec displays", () => {
    const codec = {
      isJson: () => false,
      display: (value: unknown) => ({ kind: "text" as const, text: "x".repeat((value as { len: number }).len) }),
    };
    const [narrow] = estimateColumnWidths([column("a")], [{ a: { len: 2 } }], { ...opts, codec });
    const [wide] = estimateColumnWidths([column("a")], [{ a: { len: 60 } }], { ...opts, codec });
    expect(wide).toBeGreaterThanOrEqual(60 * CHAR + CELL_PADDING_X);
    expect(narrow).toBeLessThan(wide);
  });
});

test("a codec that previews json inline sizes json cells from the preview text", () => {
  const preview = "{ street: \"10 Main Street\", city: \"Lisbon\", … }";
  const inline = {
    display: () => ({ kind: "json" as const, text: preview }),
    isJson: () => true,
    previewsJsonInline: true,
  };
  const sql = { display: () => ({ kind: "json" as const, text: preview }), isJson: () => true };
  const col = { name: "a", type: "object", isNullable: true } as any;
  const [inlineWidth] = estimateColumnWidths([col], [{ a: 1 }], { charWidth: 7, typeCharWidth, pending: [], codec: inline });
  const [sqlWidth] = estimateColumnWidths([col], [{ a: 1 }], { charWidth: 7, typeCharWidth, pending: [], codec: sql });
  expect(inlineWidth).toBeGreaterThan(sqlWidth);
  expect(inlineWidth).toBeGreaterThanOrEqual(Math.ceil(preview.length * 7 * (11 / 12)));
});

describe("code sizes", () => {
  const columns = [
    column("id", { type: "integer", isPrimary: true }),
    column("customer_reference_id", {
      type: "integer",
      foreignKey: { targetTable: "customers", targetColumn: "id" },
    }),
    column("created_at", { type: "timestamp with time zone" }),
    column("ok", { type: "boolean" }),
    column("meta", { type: "jsonb" }),
    column("x", { type: "unknown" }),
  ];
  const row = {
    id: 1,
    customer_reference_id: "123456789012345678901",
    created_at: "2026-01-01 00:00:00.000000+00",
    ok: true,
    meta: { a: 1 },
    x: "long enough",
  };
  const charWidth = (size: number) => 0.6 * size;

  test("headers keep today's widths at the default size", () => {
    expect(columns.map((col) => headerWidth(col, 7.2, typeCharWidth))).toEqual([140, 277, 200, 120, 123, 57]);
  });

  test("columns keep today's widths at the default size", () => {
    expect(estimateColumnWidths(columns, [row], { charWidth: 7.2, typeCharWidth, pending: [] })).toEqual([
      140, 277, 236, 120, 240, 107,
    ]);
  });

  test.each([10, 12, 16, 20])("the header holds its name, type label and icons at %d", (size) => {
    const metrics = gridMetrics(size);
    // Geist Mono, the default interface font, is 0.6em wide; the label is 10/12 of the code size.
    const labelChar = 0.6 * size * (10 / 12);
    // The label has always been allowed 0.4px per character less than it takes.
    const shortfall = 0.4;
    for (const [name, label, icons] of [["id", "(int4)", 1], ["created_at", "(timestamptz)", 0]] as const) {
      const col = columns.find((c) => c.name === name)!;
      const needed =
        CELL_PADDING_X + 20 * icons + name.length * charWidth(size) + 6 + label.length * (labelChar - shortfall) + 22;
      expect(headerWidth(col, charWidth(size), metrics.typeCharWidth)).toBeGreaterThanOrEqual(needed);
    }
  });
});
