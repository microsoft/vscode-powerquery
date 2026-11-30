// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import { crc32 } from "node:zlib";

import yauzl from "yauzl";

export async function readVsixFileNames(contents) {
    const zip = await yauzl.fromBufferPromise(contents, { strictFileNames: true });
    const fileNames = new Set();

    try {
        for await (const entry of zip.eachEntry()) {
            const { fileName } = entry;
            const isDirectory = fileName.endsWith("/") || Boolean((entry.externalFileAttributes >>> 16) & 0x4000);

            if (!isDirectory && fileNames.has(fileName)) {
                throw new Error(`VSIX contains duplicate file entries: ${fileName}`);
            }

            let checksum = 0;

            for await (const chunk of await zip.openReadStreamPromise(entry)) {
                checksum = crc32(chunk, checksum);
            }

            if (checksum !== entry.crc32) {
                throw new Error(`VSIX entry "${fileName}" has an invalid CRC32.`);
            }

            if (!isDirectory) {
                fileNames.add(fileName);
            }
        }
    } finally {
        zip.close();
    }

    return [...fileNames].sort();
}
