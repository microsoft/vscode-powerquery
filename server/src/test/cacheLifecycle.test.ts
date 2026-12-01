// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as LS from "vscode-languageserver/node";
import * as PQLS from "@microsoft/powerquery-language-services";
import * as PQP from "@microsoft/powerquery-parser";
import { expect } from "chai";

import { LibraryUtils } from "../library";
import { SettingsUtils } from "../settings";

describe("cacheLifecycle", () => {
    const uri: string = "file:///cache-lifecycle.pq";

    afterEach(() => {
        PQLS.AnalysisUtils.invalidateCache(uri);
    });

    for (const isWorkspaceCacheAllowed of [false, true]) {
        const title: string = isWorkspaceCacheAllowed
            ? "retains existing analyses when workspace caching remains enabled"
            : "evicts existing analyses when workspace caching is disabled";

        it(title, async () => {
            const connection: LS.Connection = {
                workspace: {
                    getConfiguration: (): Promise<{ diagnostics: { isWorkspaceCacheAllowed: boolean } }> =>
                        Promise.resolve({ diagnostics: { isWorkspaceCacheAllowed } }),
                },
            } as LS.Connection;

            const otherUri: string = "file:///cache-lifecycle-other.pq";
            const hadConfigurationCapability: boolean = SettingsUtils.getHasConfigurationCapability();

            try {
                SettingsUtils.setHasConfigurationCapability(false);
                await SettingsUtils.initializeServerSettings(connection);

                const settings: PQLS.AnalysisSettings = SettingsUtils.createAnalysisSettings(
                    LibraryUtils.createLibrary([], []),
                    PQP.Trace.NoOpTraceManagerInstance,
                );

                expect(settings.isWorkspaceCacheAllowed).to.equal(true);
                PQLS.AnalysisUtils.analysis(PQLS.textDocument(uri, 1, "1"), settings);
                PQLS.AnalysisUtils.analysis(PQLS.textDocument(otherUri, 1, "2"), settings);
                SettingsUtils.setHasConfigurationCapability(true);
                await SettingsUtils.initializeServerSettings(connection);

                expect(SettingsUtils.getServerSettings().isWorkspaceCacheAllowed).to.equal(isWorkspaceCacheAllowed);
                expect(PQLS.AnalysisUtils.invalidateCache(uri)).to.equal(isWorkspaceCacheAllowed);
                expect(PQLS.AnalysisUtils.invalidateCache(otherUri)).to.equal(isWorkspaceCacheAllowed);
            } finally {
                SettingsUtils.setHasConfigurationCapability(false);
                await SettingsUtils.initializeServerSettings(connection);
                SettingsUtils.setHasConfigurationCapability(hadConfigurationCapability);
                PQLS.AnalysisUtils.invalidateCache(otherUri);
            }
        });
    }

    it("reanalyses changed text after invalidating the same URI and version", async () => {
        const settings: PQLS.AnalysisSettings = {
            inspectionSettings: PQLS.InspectionUtils.inspectionSettings(PQP.DefaultSettings, {
                library: LibraryUtils.createLibrary([], []),
                isWorkspaceCacheAllowed: true,
            }),
            isWorkspaceCacheAllowed: true,
            traceManager: PQP.Trace.NoOpTraceManagerInstance,
            initialCorrelationId: undefined,
        };

        const original: PQLS.Analysis = PQLS.AnalysisUtils.analysis(PQLS.textDocument(uri, 1, "1"), settings);

        const originalTokens: PQP.Result<PQLS.PartialSemanticToken[] | undefined, PQP.CommonError.CommonError> =
            await original.getPartialSemanticTokens();

        PQP.ResultUtils.assertIsOk(originalTokens);

        expect(originalTokens.value?.map((token: PQLS.PartialSemanticToken) => token.tokenType)).to.deep.equal([
            "number",
        ]);

        const reopenedDocument: PQLS.TextDocument = PQLS.textDocument(uri, 1, '"new text"');
        expect(PQLS.AnalysisUtils.analysis(reopenedDocument, settings)).to.equal(original);

        PQLS.AnalysisUtils.invalidateCache(uri);

        const reopened: PQLS.Analysis = PQLS.AnalysisUtils.analysis(reopenedDocument, settings);
        expect(reopened).not.to.equal(original);

        const reopenedTokens: PQP.Result<PQLS.PartialSemanticToken[] | undefined, PQP.CommonError.CommonError> =
            await reopened.getPartialSemanticTokens();

        PQP.ResultUtils.assertIsOk(reopenedTokens);

        expect(reopenedTokens.value?.map((token: PQLS.PartialSemanticToken) => token.tokenType)).to.deep.equal([
            "string",
        ]);
    });
});
