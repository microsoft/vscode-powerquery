// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as PQLS from "@microsoft/powerquery-language-services";
import * as PQP from "@microsoft/powerquery-parser";
import { AnalysisSettings, Hover, Position, SignatureHelp } from "@microsoft/powerquery-language-services";
import { assert, expect } from "chai";
import { Assert, ResultUtils } from "@microsoft/powerquery-parser";
import { ExternalLibraryUtils, LibrarySymbolUtils, LibraryUtils, ModuleLibraryUtils } from "../library";
import { MarkupContent, ParameterInformation, SignatureInformation } from "vscode-languageserver";
import { SettingsUtils } from "../settings";

const defaultLibrary: PQLS.Library.ILibrary = LibraryUtils.createLibrary(
    [LibrarySymbolUtils.getSymbolsForLocaleAndMode(PQP.Locale.en_US, "Power Query")],
    [],
);

class NoOpCancellationToken implements PQP.ICancellationToken {
    isCancelled: () => boolean = () => false;
    throwIfCancelled: () => void = () => {};
    cancel: () => void = () => {};
}

const NoOpCancellationTokenInstance: NoOpCancellationToken = new NoOpCancellationToken();

async function assertGetHover(text: string, library?: PQLS.Library.ILibrary): Promise<PQLS.Hover | undefined> {
    const [analysis, position]: [PQLS.Analysis, Position] = createAnalysis(text, library);

    const result: PQP.Result<PQLS.Hover | undefined, PQP.CommonError.CommonError> = await analysis.getHover(
        position,
        NoOpCancellationTokenInstance,
    );

    ResultUtils.assertIsOk(result);

    return result.value;
}

async function assertGetSignatureHelp(text: string): Promise<SignatureHelp> {
    const [analysis, position]: [PQLS.Analysis, Position] = createAnalysis(text);

    const result: PQP.Result<SignatureHelp | undefined, PQP.CommonError.CommonError> = await analysis.getSignatureHelp(
        position,
        NoOpCancellationTokenInstance,
    );

    ResultUtils.assertIsOk(result);

    return (
        result.value ?? {
            signatures: [],
            activeSignature: undefined,
            activeParameter: undefined,
        }
    );
}

async function assertHoverContentEquals(
    text: string,
    expected: string,
    library?: PQLS.Library.ILibrary,
): Promise<void> {
    const hover: PQLS.Hover | undefined = await assertGetHover(text, library);
    assert(hover !== undefined, "expected hover to be defined");
    const markupContent: MarkupContent = assertAsMarkupContent(hover.contents);
    expect(markupContent.value).to.equal(expected);
}

const assertIsFunction: (
    definition: PQLS.Library.TLibraryDefinition,
) => asserts definition is PQLS.Library.LibraryFunction = PQLS.LibraryDefinitionUtils.assertIsFunction;

function assertAsMarkupContent(value: Hover["contents"]): MarkupContent {
    assertIsMarkupContent(value);

    return value;
}

function assertIsMarkupContent(value: Hover["contents"]): asserts value is MarkupContent {
    if (!MarkupContent.is(value)) {
        throw new Error(`expected value to be MarkupContent`);
    }
}

function createAnalysis(textWithPipe: string, library?: PQLS.Library.ILibrary): [PQLS.Analysis, Position] {
    const text: string = textWithPipe.replace("|", "");

    const position: Position = {
        character: textWithPipe.indexOf("|"),
        line: 0,
    };

    const analysisSettings: AnalysisSettings = {
        inspectionSettings: PQLS.InspectionUtils.inspectionSettings(PQP.DefaultSettings, {
            library: library ?? defaultLibrary,
        }),
        isWorkspaceCacheAllowed: false,
        traceManager: PQP.Trace.NoOpTraceManagerInstance,
        initialCorrelationId: undefined,
    };

    return [PQLS.AnalysisUtils.analysis(PQLS.textDocument(textWithPipe, 1, text), analysisSettings), position];
}

describe(`StandardLibrary`, () => {
    describe(`simple`, () => {
        it("index const by name", () => {
            const definitionKey: string = "BinaryOccurrence.Required";

            const libraryDefinition: PQLS.Library.TLibraryDefinition | undefined =
                defaultLibrary.libraryDefinitions.staticLibraryDefinitions.get(definitionKey);

            if (libraryDefinition === undefined) {
                throw new Error(`expected constant '${definitionKey}' was not found`);
            }

            expect(libraryDefinition.label).eq(definitionKey, "unexpected label");
            expect(libraryDefinition.description.length).greaterThan(0, "summary should not be empty");
            expect(libraryDefinition.kind).eq(PQLS.Library.LibraryDefinitionKind.Constant);
            expect(libraryDefinition.asPowerQueryType.kind).eq(PQP.Language.Type.TypeKind.Number);
        });

        it("index function by name", () => {
            const exportKey: string = "List.Distinct";

            const libraryDefinition: PQLS.Library.TLibraryDefinition | undefined =
                defaultLibrary.libraryDefinitions.staticLibraryDefinitions.get(exportKey);

            if (libraryDefinition === undefined) {
                throw new Error(`expected constant '${exportKey}' was not found`);
            }

            assertIsFunction(libraryDefinition);

            expect(libraryDefinition.label !== null);
            expect(libraryDefinition.parameters[0].typeKind).eq(PQP.Language.Type.TypeKind.List);
            expect(libraryDefinition.parameters[1].typeKind).eq(PQP.Language.Type.TypeKind.Any);
        });

        it("#date constructor", () => {
            const exportKey: string = "#date";

            const libraryDefinition: PQLS.Library.TLibraryDefinition | undefined =
                defaultLibrary.libraryDefinitions.staticLibraryDefinitions.get(exportKey);

            if (libraryDefinition === undefined) {
                throw new Error(`expected constant '${exportKey}' was not found`);
            }

            assertIsFunction(libraryDefinition);

            expect(libraryDefinition.label !== null);
            expect(libraryDefinition.kind).eq(PQLS.Library.LibraryDefinitionKind.Function);
            expect(libraryDefinition.parameters.length).eq(3, "expecting 3 parameters in first signature");
            expect(libraryDefinition.parameters[0].label).eq("year");
            expect(libraryDefinition.parameters[0].typeKind).eq(PQP.Language.Type.TypeKind.Number);
        });
    });

    describe(`StandardLibrary`, () => {
        describe(`Table.AddColumn`, () => {
            it(`getHover`, async () => {
                const expression: string = `let foo = Table.AddColumn(1 as table, "bar", each 1) in fo|o`;
                const expected: string = "[let-variable] foo: table [bar: 1, ...]";
                await assertHoverContentEquals(expression, expected);
            });

            it("getSignatureHelp", async () => {
                const signatureHelp: SignatureHelp = await assertGetSignatureHelp("Table.AddColumn(|");

                expect(signatureHelp.activeParameter).to.equal(0);
                expect(signatureHelp.activeSignature).to.equal(0);
                expect(signatureHelp.signatures.length).to.equal(1);

                const signature: SignatureInformation = PQP.Assert.asDefined(signatureHelp.signatures[0]);
                Assert.isDefined(signature.documentation);

                expect(signature.documentation).to.equal(
                    `Adds a column with the specified name. The value is computed using the specified selection function with each row taken as an input.`,
                );

                Assert.isDefined(signature.parameters);
                expect(signature.parameters.length).to.equal(4);
                const parameters: ReadonlyArray<ParameterInformation> = signature.parameters;

                const firstParameter: ParameterInformation = PQP.Assert.asDefined(parameters[0]);
                expect(firstParameter.label).to.equal(PQP.Language.Constant.PrimitiveTypeConstant.Table);

                const secondParameter: ParameterInformation = PQP.Assert.asDefined(parameters[1]);
                expect(secondParameter.label).to.equal("newColumnName");

                const thirdParameter: ParameterInformation = PQP.Assert.asDefined(parameters[2]);
                expect(thirdParameter.label).to.equal("columnGenerator");

                const fourthParameter: ParameterInformation = PQP.Assert.asDefined(parameters[3]);
                expect(fourthParameter.label).to.equal("columnType");
            });
        });
    });
});

// TODO: This is hardcoded for testing purposes but needs to be kept in sync with the actual library symbol format.
const additionalSymbolJsonStr: string = `[{"name":"ExtensionTest.Contents","documentation":null,"completionItemKind":3,"functionParameters":[{"name":"message","type":"nullable text","isRequired":false,"isNullable":true,"caption":null,"description":null,"sampleValues":null,"allowedValues":null,"defaultValue":null,"fields":null,"enumNames":null,"enumCaptions":null}],"isDataSource":true,"type":"any"}]`;

describe(`moduleLibraryUpdated`, () => {
    afterEach(() => {
        ModuleLibraryUtils.clearCache();
        LibraryUtils.clearCache();
        PQLS.AnalysisUtils.clearCache();
    });

    for (const roots of [
        ["file:///workspace/a", "file:///workspace/b"],
        ["file:///workspace/b", "file:///workspace/a"],
    ]) {
        it(`isolates module symbols when ${roots[0]} is requested first`, () => {
            const symbols: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);

            for (const root of roots) {
                ModuleLibraryUtils.onModuleAdded(root, [{ ...symbols[0], name: `${root}.Contents` }]);
            }

            for (const root of roots) {
                const library: PQLS.Library.ILibrary = SettingsUtils.getLibrary(`${root}/query.pq`);

                const definitions: ReadonlyMap<string, PQLS.Library.TLibraryDefinition> =
                    library.libraryDefinitions.dynamicLibraryDefinitions();

                expect([...definitions.keys()]).to.deep.equal([`${root}.Contents`]);
                expect(SettingsUtils.getLibrary(`${root}/other.pq`)).to.equal(library);
            }
        });
    }

    it(`uses the most specific module scope without matching sibling prefixes`, () => {
        const symbols: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);
        ModuleLibraryUtils.onModuleAdded("file:///workspace/root", [{ ...symbols[0], name: "Parent.Contents" }]);

        ModuleLibraryUtils.onModuleAdded("file:///workspace/root/nested/", [
            { ...symbols[0], name: "Nested.Contents" },
        ]);

        const parent: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/root/query.pq");
        const nested: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/root/nested/query.pq");
        const sibling: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/root-other/query.pq");

        expect([...parent.libraryDefinitions.dynamicLibraryDefinitions().keys()]).to.deep.equal(["Parent.Contents"]);
        expect([...nested.libraryDefinitions.dynamicLibraryDefinitions().keys()]).to.deep.equal(["Nested.Contents"]);
        expect(sibling.libraryDefinitions.dynamicLibraryDefinitions().size).to.equal(0);
    });

    it(`retains parent definitions after a nested module is registered`, () => {
        const symbols: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);
        ModuleLibraryUtils.onModuleAdded("file:///workspace/root", [{ ...symbols[0], name: "Parent.Contents" }]);

        const parent: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/root/nested/a.pq");
        expect(SettingsUtils.getLibrary("file:///workspace/root/b.pq")).to.equal(parent);

        ModuleLibraryUtils.onModuleAdded("file:///workspace/root/nested", [{ ...symbols[0], name: "Nested.Contents" }]);

        LibraryUtils.clearCache();

        expect([...parent.libraryDefinitions.dynamicLibraryDefinitions().keys()]).to.deep.equal(["Parent.Contents"]);

        const nested: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/root/nested/a.pq");
        expect([...nested.libraryDefinitions.dynamicLibraryDefinitions().keys()]).to.deep.equal(["Nested.Contents"]);
    });

    it(`shares static definitions across scopes until library inputs change`, () => {
        const symbols: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);
        ModuleLibraryUtils.onModuleAdded("file:///workspace/a", symbols);
        ModuleLibraryUtils.onModuleAdded("file:///workspace/b", symbols);

        const first: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/a/query.pq");
        const second: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/b/query.pq");
        expect(second).not.to.equal(first);

        expect(second.libraryDefinitions.staticLibraryDefinitions).to.equal(
            first.libraryDefinitions.staticLibraryDefinitions,
        );

        ExternalLibraryUtils.addLibaries(new Map([["SharedStaticTest", symbols]]));
        LibraryUtils.clearCache();

        try {
            const updated: PQLS.Library.ILibrary = SettingsUtils.getLibrary("file:///workspace/a/query.pq");

            expect(updated.libraryDefinitions.staticLibraryDefinitions).not.to.equal(
                first.libraryDefinitions.staticLibraryDefinitions,
            );

            expect(updated.libraryDefinitions.staticLibraryDefinitions.has("ExtensionTest.Contents")).to.equal(true);
            expect(first.libraryDefinitions.staticLibraryDefinitions.has("ExtensionTest.Contents")).to.equal(false);
        } finally {
            ExternalLibraryUtils.removeLibraries(["SharedStaticTest"]);
        }
    });

    it(`refreshes cached signature help after the same module symbol changes`, async () => {
        const uri: string = "file:///workspace/root/query.pq";
        const scope: string = "file:///workspace/root";
        const symbols: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);
        const document: PQLS.TextDocument = PQLS.textDocument(uri, 1, "ExtensionTest.Contents(");
        const position: Position = { line: 0, character: document.getText().length };
        ModuleLibraryUtils.onModuleAdded(scope, symbols);

        const originalLibrary: PQLS.Library.ILibrary = SettingsUtils.getLibrary(uri);

        const originalSettings: AnalysisSettings = SettingsUtils.createAnalysisSettings(
            originalLibrary,
            PQP.Trace.NoOpTraceManagerInstance,
        );

        const original: PQLS.Analysis = PQLS.AnalysisUtils.analysis(document, originalSettings);
        expect(PQLS.AnalysisUtils.analysis(document, originalSettings)).to.equal(original);

        const before: PQP.Result<SignatureHelp | undefined, PQP.CommonError.CommonError> =
            await original.getSignatureHelp(position, NoOpCancellationTokenInstance);

        ResultUtils.assertIsOk(before);
        expect(before.value?.signatures[0].parameters?.[0].label).to.equal("message");

        const parameters: PQLS.LibrarySymbol.LibrarySymbol["functionParameters"] = symbols[0].functionParameters;
        Assert.isDefined(parameters);

        ModuleLibraryUtils.onModuleAdded(scope, [
            { ...symbols[0], functionParameters: [{ ...parameters[0], name: "updatedMessage" }] },
        ]);

        LibraryUtils.clearCache();

        const library: PQLS.Library.ILibrary = SettingsUtils.getLibrary(uri);

        const updated: PQLS.Analysis = PQLS.AnalysisUtils.analysis(
            document,
            SettingsUtils.createAnalysisSettings(library, PQP.Trace.NoOpTraceManagerInstance),
        );

        expect(updated).not.to.equal(original);

        const after: PQP.Result<SignatureHelp | undefined, PQP.CommonError.CommonError> =
            await updated.getSignatureHelp(position, NoOpCancellationTokenInstance);

        ResultUtils.assertIsOk(after);
        expect(after.value?.signatures[0].parameters?.[0].label).to.equal("updatedMessage");

        await assertHoverContentEquals(
            "ExtensionTest.Con|tents",
            "[library function] ExtensionTest.Contents: (message: optional nullable text) => any",
            originalLibrary,
        );
    });

    describe(`single export`, () => {
        it(`SDK call format`, () => {
            const libraryJson: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);
            expect(libraryJson.length).to.equal(1, "expected 1 export");
            expect(libraryJson[0].name).to.equal("ExtensionTest.Contents");
        });

        it(`ModuleLibraries`, () => {
            ModuleLibraryUtils.clearCache();
            expect(ModuleLibraryUtils.getModuleCount()).to.equal(0);

            const libraryJson: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);
            ModuleLibraryUtils.onModuleAdded("testing", libraryJson);
            expect(ModuleLibraryUtils.getModuleCount()).to.equal(1);

            ModuleLibraryUtils.clearCache();
            expect(ModuleLibraryUtils.getModuleCount()).to.equal(0);
        });
    });
});

describe(`setLibrarySymbols`, () => {
    const libraryKey: string = "Testing";

    const testLibrary: ReadonlyMap<string, PQLS.LibrarySymbol.LibrarySymbol[]> = new Map([
        [libraryKey, JSON.parse(additionalSymbolJsonStr)],
    ]);

    before(() => {
        ExternalLibraryUtils.addLibaries(testLibrary);
    });

    it(`Library registered`, () => {
        const symbols: ReadonlyArray<ExternalLibraryUtils.ExternalSymbolLibrary> = ExternalLibraryUtils.getSymbols();
        expect(symbols.length).to.equal(1, "expected 1 library");
        expect(symbols[0].length).to.equal(1, "expected 1 symbol");
    });

    it(`hover for external symbol`, async () => {
        const expression: string = `let foo = ExtensionTest.Con|tents("hello") in foo`;
        const expected: string = "[library function] ExtensionTest.Contents: (message: optional nullable text) => any";
        const library: PQLS.Library.ILibrary = SettingsUtils.getLibrary("test");
        await assertHoverContentEquals(expression, expected, library);
    });

    after(() => {
        ExternalLibraryUtils.removeLibraries([libraryKey]);
        expect(ExternalLibraryUtils.getSymbols().length).to.equal(0, "expected 0 libraries");
    });
});

describe(`ExternalLibraryUtils overlap detection`, () => {
    const symbolA: PQLS.LibrarySymbol.LibrarySymbol[] = JSON.parse(additionalSymbolJsonStr);

    afterEach(() => {
        ExternalLibraryUtils.removeLibraries(ExternalLibraryUtils.getRegisteredModuleNames());
    });

    it(`getRegisteredModuleNames returns all registered module names`, () => {
        ExternalLibraryUtils.addLibaries(new Map([["ModuleA", symbolA]]));
        ExternalLibraryUtils.addLibaries(new Map([["ModuleB", symbolA]]));

        const names: ReadonlyArray<string> = ExternalLibraryUtils.getRegisteredModuleNames();
        expect(names).to.have.lengthOf(2);
        expect(names).to.include("ModuleA");
        expect(names).to.include("ModuleB");
    });

    it(`getOverlappingSymbols returns empty when no overlaps`, () => {
        const uniqueSymbol: PQLS.LibrarySymbol.LibrarySymbol[] = [{ ...symbolA[0], name: "UniqueConnector.Contents" }];

        ExternalLibraryUtils.addLibaries(new Map([["ModuleA", symbolA]]));
        ExternalLibraryUtils.addLibaries(new Map([["ModuleB", uniqueSymbol]]));

        const overlaps: ReadonlyMap<string, ReadonlyArray<string>> = ExternalLibraryUtils.getOverlappingSymbols();
        expect(overlaps.size).to.equal(0);
    });

    it(`getOverlappingSymbols detects same symbol registered by different modules`, () => {
        ExternalLibraryUtils.addLibaries(new Map([["folderA::ConnectorX", symbolA]]));
        ExternalLibraryUtils.addLibaries(new Map([["folderB::ConnectorX", symbolA]]));

        const overlaps: ReadonlyMap<string, ReadonlyArray<string>> = ExternalLibraryUtils.getOverlappingSymbols();
        expect(overlaps.size).to.equal(1);

        const modules: ReadonlyArray<string> | undefined = overlaps.get("ExtensionTest.Contents");
        assert(modules !== undefined, "expected overlapping entry for ExtensionTest.Contents");
        expect(modules).to.have.lengthOf(2);
        expect(modules).to.include("folderA::ConnectorX");
        expect(modules).to.include("folderB::ConnectorX");
    });

    it(`getOverlappingSymbols does not flag same module overwriting itself`, () => {
        ExternalLibraryUtils.addLibaries(new Map([["ModuleA", symbolA]]));
        // Overwrite with same key — still only one module
        ExternalLibraryUtils.addLibaries(new Map([["ModuleA", symbolA]]));

        const overlaps: ReadonlyMap<string, ReadonlyArray<string>> = ExternalLibraryUtils.getOverlappingSymbols();
        expect(overlaps.size).to.equal(0);
    });

    it(`removeLibraries clears overlap`, () => {
        ExternalLibraryUtils.addLibaries(new Map([["folderA::ConnectorX", symbolA]]));
        ExternalLibraryUtils.addLibaries(new Map([["folderB::ConnectorX", symbolA]]));

        expect(ExternalLibraryUtils.getOverlappingSymbols().size).to.equal(1);

        ExternalLibraryUtils.removeLibraries(["folderA::ConnectorX"]);

        expect(ExternalLibraryUtils.getOverlappingSymbols().size).to.equal(0);
        expect(ExternalLibraryUtils.getRegisteredModuleNames()).to.have.lengthOf(1);
    });
});
