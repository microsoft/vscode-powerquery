// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as PQLS from "@microsoft/powerquery-language-services";
import * as PQP from "@microsoft/powerquery-parser";
import { expect } from "chai";

import { LibraryUtils } from "../library";

describe("cacheLifecycle", () => {
    const uri: string = "file:///cache-lifecycle.pq";

    afterEach(() => {
        PQLS.AnalysisUtils.invalidateCache(uri);
    });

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
