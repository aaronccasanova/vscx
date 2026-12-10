import * as assert from "node:assert/strict";
import * as nodeTest from "node:test";

import { serializeValue } from "./serialization.js";

nodeTest.test("preserves plain records that resemble VS Code values", () => {
  const positionRecord = { line: 1, character: 2, label: "match" };
  const rangeRecord = { start: positionRecord, end: positionRecord, label: "range" };
  const uriRecord = {
    scheme: "file",
    authority: "",
    path: "/example.ts",
    query: "",
    fragment: "",
    fsPath: "/example.ts",
    label: "file",
  };
  const locationRecord = { uri: uriRecord, range: rangeRecord, label: "location" };
  const records = [
    { line: 1, character: 2 },
    positionRecord,
    { start: {}, end: {}, label: "interval" },
    rangeRecord,
    uriRecord,
    { uri: {}, range: {}, label: "reference" },
    locationRecord,
  ];

  assert.deepEqual(serializeValue(records), records);
  assert.deepEqual(serializeValue({ records }), { records });

  for (const record of records) {
    const recordWithNullPrototype = Object.assign(Object.create(null), record);

    assert.deepEqual(serializeValue(recordWithNullPrototype), record);
  }
});

nodeTest.test("handles property errors in records that resemble VS Code values", () => {
  const record = {
    get line(): number {
      throw new Error("line unavailable");
    },
    character: 2,
    label: "match",
  };

  assert.deepEqual(serializeValue(record), {
    line: { $type: "property-error", message: "line unavailable" },
    character: 2,
    label: "match",
  });
});

nodeTest.test("applies serialization limits to records that resemble VS Code values", () => {
  const record = { line: 1, character: 2, label: "match" };

  assert.deepEqual(serializeValue(record, { maximumDepth: 0 }), {
    line: { $type: "unserializable", reason: "depth-limit" },
    character: { $type: "unserializable", reason: "depth-limit" },
    label: { $type: "unserializable", reason: "depth-limit" },
  });
  assert.deepEqual(serializeValue(record, { maximumEntries: 2 }), {
    line: 1,
    character: { $type: "unserializable", reason: "entry-limit" },
    label: { $type: "unserializable", reason: "entry-limit" },
  });
  assert.deepEqual(serializeValue(record, { maximumStringLength: 2 }), {
    line: 1,
    character: 2,
    label: { $type: "truncated-string", length: 5, value: "ma" },
  });
});

nodeTest.test("retains VS Code tags for supported class instances", () => {
  class Position {
    constructor(public line: number, public character: number) {}
  }

  class Range {
    constructor(public start: Position, public end: Position) {}
  }

  class Uri {
    authority = "";
    fragment = "";
    fsPath = "/example.ts";
    path = "/example.ts";
    query = "";
    scheme = "file";

    toString(): string {
      return "file:///example.ts";
    }
  }

  class Location {
    constructor(public uri: Uri, public range: Range) {}
  }

  class WorkspaceEdit {
    entries(): Iterable<unknown> {
      return [[uri, [{ range, newText: "replacement" }]]];
    }
  }

  const position = new Position(1, 2);
  const range = new Range(position, position);
  const uri = new Uri();
  const positionSerialized = { $type: "vscode.Position", line: 1, character: 2 };
  const rangeSerialized = {
    $type: "vscode.Range",
    start: positionSerialized,
    end: positionSerialized,
  };
  const uriSerialized = {
    $type: "vscode.Uri",
    scheme: "file",
    authority: "",
    path: "/example.ts",
    query: "",
    fragment: "",
    fsPath: "/example.ts",
    value: "file:///example.ts",
  };

  assert.deepEqual(serializeValue(position), positionSerialized);
  assert.deepEqual(serializeValue(range), rangeSerialized);
  assert.deepEqual(serializeValue(uri), uriSerialized);
  assert.deepEqual(serializeValue(new Location(uri, range)), {
    $type: "vscode.Location",
    uri: uriSerialized,
    range: rangeSerialized,
  });
  assert.deepEqual(serializeValue(new WorkspaceEdit()), {
    $type: "vscode.WorkspaceEdit",
    entries: [[uriSerialized, [{ range: rangeSerialized, newText: "replacement" }]]],
  });
});
