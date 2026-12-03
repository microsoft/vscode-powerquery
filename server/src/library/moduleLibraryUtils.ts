// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as PQLS from "@microsoft/powerquery-language-services";

import { LibrarySymbolUtils } from ".";

export function clearCache(): void {
    moduleLibraryByUri.clear();
}

export function getAsDynamicLibraryDefinitions(
    scope: string | undefined,
): () => ReadonlyMap<string, PQLS.Library.TLibraryDefinition> {
    const definitions: ReadonlyMap<string, PQLS.Library.TLibraryDefinition> =
        scope === undefined ? new Map() : (moduleLibraryByUri.get(scope) ?? new Map());

    return () => definitions;
}

export function getModuleScope(uri: string): string | undefined {
    let scope: string | undefined;

    for (const connectorUri of moduleLibraryByUri.keys()) {
        const prefix: string = connectorUri.endsWith("/") ? connectorUri : `${connectorUri}/`;

        if (
            (uri === connectorUri || uri.startsWith(prefix)) &&
            (scope === undefined || connectorUri.length > scope.length)
        ) {
            scope = connectorUri;
        }
    }

    return scope;
}

export function getModuleCount(): number {
    return moduleLibraryByUri.size;
}

export function onModuleAdded(uri: string, moduleSymbols: ReadonlyArray<PQLS.LibrarySymbol.LibrarySymbol>): void {
    moduleLibraryByUri.set(uri, LibrarySymbolUtils.toLibraryDefinitions(moduleSymbols));
}

export function onModuleRemoved(uri: string): void {
    moduleLibraryByUri.delete(uri);
}

const moduleLibraryByUri: Map<string, ReadonlyMap<string, PQLS.Library.TLibraryDefinition>> = new Map();
