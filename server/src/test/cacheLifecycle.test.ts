// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as LS from "vscode-languageserver/node";
import * as path from "path";
import { ChildProcess, fork } from "child_process";
import { expect } from "chai";

describe("cacheLifecycle", () => {
    let server: ChildProcess;
    let connection: LS.ProtocolConnection;
    let exited: Promise<void>;

    before(async () => {
        server = fork(path.join(__dirname, "..", "server.ts"), ["--node-ipc"], {
            execArgv: ["--require", "ts-node/register"],
            stdio: ["ignore", "inherit", "inherit", "ipc"],
        });

        exited = new Promise((resolve: () => void, reject: (error: Error) => void) => {
            server.once("exit", resolve);
            server.once("error", reject);
        });

        connection = LS.createProtocolConnection(new LS.IPCMessageReader(server), new LS.IPCMessageWriter(server));

        const ready: Promise<void> = new Promise((resolve: () => void) => {
            connection.onRequest(LS.DiagnosticRefreshRequest.type, () => {
                resolve();
            });
        });

        connection.listen();

        await connection.sendRequest(LS.InitializeRequest.type, {
            processId: process.pid,
            rootUri: null,
            capabilities: {},
        });

        await connection.sendNotification(LS.InitializedNotification.type, {});
        await ready;
    }).timeout(20000);

    after(async () => {
        connection?.dispose();
        server?.kill();
        await exited;
    });

    it("reanalyses changed text after closing and reopening the same URI and version", async () => {
        const uri: string = "file:///cache-lifecycle.pq";

        await connection.sendNotification(LS.DidOpenTextDocumentNotification.type, {
            textDocument: { uri, languageId: "powerquery", version: 1, text: "1" },
        });

        const original: LS.SemanticTokens | null = await connection.sendRequest(LS.SemanticTokensRequest.type, {
            textDocument: { uri },
        });

        await connection.sendNotification(LS.DidCloseTextDocumentNotification.type, {
            textDocument: { uri },
        });

        await connection.sendNotification(LS.DidOpenTextDocumentNotification.type, {
            textDocument: { uri, languageId: "powerquery", version: 1, text: '"new text"' },
        });

        const reopened: LS.SemanticTokens | null = await connection.sendRequest(LS.SemanticTokensRequest.type, {
            textDocument: { uri },
        });

        expect(original?.data).to.deep.equal([0, 0, 1, 5, 0]);
        expect(reopened?.data).to.deep.equal([0, 0, 10, 6, 0]);
    });
});
