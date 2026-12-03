// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as LS from "vscode-languageserver/node";
import * as PQF from "@microsoft/powerquery-formatter";
import * as PQLS from "@microsoft/powerquery-language-services";
import * as PQP from "@microsoft/powerquery-parser";
import { TextDocument } from "vscode-languageserver-textdocument";

import { DefaultServerSettings, ServerSettings } from "./settings";
import { ExternalLibraryUtils, LibrarySymbolUtils, LibraryUtils, ModuleLibraryUtils } from "../library";
import { CancellationTokenUtils } from "../cancellationToken";

let serverSettings: ServerSettings = DefaultServerSettings;
let hasConfigurationCapability: boolean = false;

export async function initializeServerSettings(connection: LS.Connection): Promise<void> {
    const settings: ServerSettings = await fetchConfigurationSettings(connection);

    if (serverSettings.isWorkspaceCacheAllowed && !settings.isWorkspaceCacheAllowed) {
        PQLS.AnalysisUtils.clearCache();
    }

    serverSettings = settings;
}

export function createAnalysisSettings(
    library: PQLS.Library.ILibrary,
    traceManager: PQP.Trace.TraceManager,
): PQLS.AnalysisSettings {
    return {
        inspectionSettings: createInspectionSettings(library, traceManager),
        isWorkspaceCacheAllowed: serverSettings.isWorkspaceCacheAllowed,
        traceManager,
        initialCorrelationId: undefined,
    };
}

export function createCancellationToken(cancellationToken: LS.CancellationToken | undefined): PQP.ICancellationToken {
    return CancellationTokenUtils.createAdapterOrTimedCancellation(cancellationToken, serverSettings.symbolTimeoutInMs);
}

export function createFormattingSettings(
    document: TextDocument,
    formattingOptions: LS.FormattingOptions,
    cancellationToken: LS.CancellationToken | undefined,
    settings: ServerSettings = serverSettings,
): PQF.FormatSettings {
    const firstNewline: string | undefined = document.getText().match(/\r?\n/)?.[0];

    return {
        ...PQP.DefaultSettings,
        ...PQF.DefaultSettings,
        locale: settings.locale,
        indentationLiteral: formattingOptions.insertSpaces
            ? PQF.IndentationLiteral.SpaceX4
            : PQF.IndentationLiteral.Tab,
        newlineLiteral: deriveNewlineLiteral(firstNewline),
        cancellationToken: CancellationTokenUtils.createAdapterOrTimedCancellation(
            cancellationToken,
            settings.symbolTimeoutInMs,
        ),
    };
}

function deriveNewlineLiteral(newline: string | undefined): PQF.NewlineLiteral {
    switch (newline) {
        case PQF.NewlineLiteral.Unix:
            return PQF.NewlineLiteral.Unix;

        case PQF.NewlineLiteral.Windows:
            return PQF.NewlineLiteral.Windows;

        case undefined:
            return PQF.DefaultSettings.newlineLiteral;

        default:
            return PQF.DefaultSettings.newlineLiteral;
    }
}

export function createInspectionSettings(
    library: PQLS.Library.ILibrary,
    traceManager: PQP.Trace.TraceManager,
    cancellationToken?: PQP.ICancellationToken,
): PQLS.InspectionSettings {
    return PQLS.InspectionUtils.inspectionSettings(
        {
            ...PQP.DefaultSettings,
            locale: serverSettings.locale,
            traceManager,
            cancellationToken,
        },
        {
            library,
            isWorkspaceCacheAllowed: serverSettings.isWorkspaceCacheAllowed,
            typeStrategy: serverSettings.typeStrategy,
        },
    );
}

export function createValidationSettings(
    library: PQLS.Library.ILibrary,
    traceManager: PQP.Trace.TraceManager,
    cancellationToken?: PQP.ICancellationToken,
): PQLS.ValidationSettings {
    const inspectionSettings: PQLS.InspectionSettings = createInspectionSettings(
        library,
        traceManager,
        cancellationToken,
    );

    return PQLS.ValidationSettingsUtils.createValidationSettings(inspectionSettings, {
        checkForDuplicateIdentifiers: serverSettings.checkForDuplicateIdentifiers,
        checkInvokeExpressions: serverSettings.checkInvokeExpressions,
    });
}

export async function fetchConfigurationSettings(connection: LS.Connection): Promise<ServerSettings> {
    if (!hasConfigurationCapability) {
        return DefaultServerSettings;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const config: any = await connection.workspace.getConfiguration({ section: "powerquery" });
    const typeStrategy: PQLS.TypeStrategy | undefined = config?.diagnostics?.typeStrategy;
    const experimental: boolean = config?.general?.experimental;

    return {
        checkForDuplicateIdentifiers: true,
        checkInvokeExpressions: false,
        experimental,
        isBenchmarksEnabled: config?.benchmark?.enable ?? false,
        isWorkspaceCacheAllowed: config?.diagnostics?.isWorkspaceCacheAllowed ?? true,
        locale: config?.general?.locale ?? PQP.DefaultLocale,
        mode: deriveMode(config?.general?.mode),
        symbolTimeoutInMs: config?.timeout?.symbolTimeoutInMs,
        typeStrategy: typeStrategy ? deriveTypeStrategy(typeStrategy) : PQLS.TypeStrategy.Primitive,
    };
}

export function getServerSettings(): ServerSettings {
    return serverSettings;
}

export function getLibrary(uri: string): PQLS.Library.ILibrary {
    const moduleScope: string | undefined = ModuleLibraryUtils.getModuleScope(uri);

    const cacheKey: string = LibraryUtils.createCacheKey(serverSettings.locale, serverSettings.mode, moduleScope);

    const result: PQLS.Library.ILibrary | undefined = LibraryUtils.getLibrary(cacheKey);

    if (result) {
        return result;
    }

    return LibraryUtils.createLibraryAndSetCache(
        cacheKey,
        LibraryUtils.createCacheKey(serverSettings.locale, serverSettings.mode, undefined),
        [
            LibrarySymbolUtils.getSymbolsForLocaleAndMode(serverSettings.locale, serverSettings.mode),
            ExternalLibraryUtils.getSymbols().flat(),
        ],
        [ModuleLibraryUtils.getAsDynamicLibraryDefinitions(moduleScope)],
    );
}

export function getHasConfigurationCapability(): boolean {
    return hasConfigurationCapability;
}

export function setHasConfigurationCapability(value: boolean): void {
    hasConfigurationCapability = value;
}

function deriveMode(value: string | undefined): "Power Query" | "SDK" {
    switch (value) {
        case "SDK":
        case "Power Query":
            return value;

        case undefined:
            return "Power Query";
        default:
            return "Power Query";
    }
}

function deriveTypeStrategy(value: string): PQLS.TypeStrategy {
    switch (value) {
        case PQLS.TypeStrategy.Extended:
        case PQLS.TypeStrategy.Primitive:
            return value;

        default:
            throw new PQP.CommonError.InvariantError(`could not derive typeStrategy`);
    }
}
