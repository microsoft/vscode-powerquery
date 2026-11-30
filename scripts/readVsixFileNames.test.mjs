// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import assert from "node:assert/strict";
import { buffer } from "node:stream/consumers";
import { test } from "node:test";

import yazl from "yazl";

import { readVsixFileNames } from "./readVsixFileNames.mjs";

async function createZip(addEntries) {
    const zip = new yazl.ZipFile();
    const contents = buffer(zip.outputStream);
    addEntries(zip);
    zip.end();
    return contents;
}

test("lists sorted files, excluding directories, when the ZIP comment ends with the EOCD signature", async () => {
    const archive = await createZip(zip => {
        zip.addEmptyDirectory("extension/");
        zip.addBuffer(Buffer.from("server"), "extension/server.js");
        zip.addBuffer(Buffer.from("client"), "extension/client.js");
    });

    // The writer rejects this comment, so append it to the generated ZIP.
    const comment = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
    archive.writeUInt16LE(comment.length, archive.length - 2);

    assert.deepEqual(await readVsixFileNames(Buffer.concat([archive, comment])), [
        "extension/client.js",
        "extension/server.js",
    ]);
});

test("rejects duplicate file entries", async () => {
    const archive = await createZip(zip => {
        zip.addBuffer(Buffer.from("first"), "extension/client.js");
        zip.addBuffer(Buffer.from("second"), "extension/client.js");
    });

    await assert.rejects(readVsixFileNames(archive), /duplicate file entries: extension\/client\.js/);
});

test("rejects a file with a CRC mismatch even when its size is unchanged", async () => {
    const contents = Buffer.from("original bundle");
    const archive = await createZip(zip => {
        zip.addBuffer(contents, "extension/client.js", { compress: false });
    });
    const offset = archive.indexOf(contents);
    assert.notEqual(offset, -1);
    archive[offset] ^= 1;

    await assert.rejects(readVsixFileNames(archive), /extension\/client\.js.*invalid CRC32/);
});
