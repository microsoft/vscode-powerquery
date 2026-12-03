// Copyright (c) Microsoft Corporation.
// Licensed under the MIT license.

import * as PQLS from "@microsoft/powerquery-language-services";
import * as PQP from "@microsoft/powerquery-parser";

import * as SdkLibrarySymbolsEnUs from "./sdk/sdk-enUs.json";
import * as StandardLibrarySymbolsEnUs from "./standard/standard-enUs.json";
import { LibrarySymbolUtils } from ".";
import { wrapSmartTypeResolver } from "./libraryTypeResolver";

export const StandardLibrarySymbolByLocale: ReadonlyMap<
    string,
    ReadonlyArray<PQLS.LibrarySymbol.LibrarySymbol>
> = new Map([[PQP.Locale.en_US, StandardLibrarySymbolsEnUs]]);

export const SdkLibrarySymbols: ReadonlyMap<string, ReadonlyArray<PQLS.LibrarySymbol.LibrarySymbol>> = new Map([
    [PQP.Locale.en_US, SdkLibrarySymbolsEnUs],
]);

export function clearCache(): void {
    // PQLS replaces cached analyses on the next request when their library identity changes.
    libraryByCacheKey.clear();
    staticDefinitionsByCacheKey.clear();
}

export function createCacheKey(locale: string, mode: string, moduleScope: string | undefined): string {
    return JSON.stringify([locale, mode, moduleScope]);
}

export function createLibrary(
    staticLibraryDefinitionCollection: ReadonlyArray<ReadonlyArray<PQLS.LibrarySymbol.LibrarySymbol>>,
    dynamicLibraryDefinitionCollection: ReadonlyArray<() => ReadonlyMap<string, PQLS.Library.TLibraryDefinition>>,
): PQLS.Library.ILibrary {
    return createLibraryWithDefinitions(
        createStaticLibraryDefinitions(staticLibraryDefinitionCollection),
        dynamicLibraryDefinitionCollection,
    );
}

function createStaticLibraryDefinitions(
    staticLibraryDefinitionCollection: ReadonlyArray<ReadonlyArray<PQLS.LibrarySymbol.LibrarySymbol>>,
): ReadonlyMap<string, PQLS.Library.TLibraryDefinition> {
    const staticLibraryDefinitions: Map<string, PQLS.Library.TLibraryDefinition> = new Map();

    for (const collection of staticLibraryDefinitionCollection) {
        for (const [key, value] of LibrarySymbolUtils.toLibraryDefinitions(collection).entries()) {
            staticLibraryDefinitions.set(key, value);
        }
    }

    return staticLibraryDefinitions;
}

function createLibraryWithDefinitions(
    staticLibraryDefinitions: ReadonlyMap<string, PQLS.Library.TLibraryDefinition>,
    dynamicLibraryDefinitionCollection: ReadonlyArray<() => ReadonlyMap<string, PQLS.Library.TLibraryDefinition>>,
): PQLS.Library.ILibrary {
    const dynamicLibraryDefinitions: () => ReadonlyMap<string, PQLS.Library.TLibraryDefinition> = () => {
        const result: Map<string, PQLS.Library.TLibraryDefinition> = new Map();

        for (const collection of dynamicLibraryDefinitionCollection) {
            for (const [key, value] of collection()) {
                result.set(key, value);
            }
        }

        return result;
    };

    const library: PQLS.Library.ILibrary = {
        externalTypeResolver: wrapSmartTypeResolver(
            PQLS.LibraryDefinitionUtils.externalTypeResolver({
                staticLibraryDefinitions,
                dynamicLibraryDefinitions,
            }),
        ),
        libraryDefinitions: {
            staticLibraryDefinitions,
            dynamicLibraryDefinitions,
        },
    };

    return library;
}

export function createLibraryAndSetCache(
    cacheKey: string,
    staticCacheKey: string,
    staticLibraryDefinitionCollection: ReadonlyArray<ReadonlyArray<PQLS.LibrarySymbol.LibrarySymbol>>,
    dynamicLibraryDefinitionCollection: ReadonlyArray<() => ReadonlyMap<string, PQLS.Library.TLibraryDefinition>>,
): PQLS.Library.ILibrary {
    let staticLibraryDefinitions: ReadonlyMap<string, PQLS.Library.TLibraryDefinition> | undefined =
        staticDefinitionsByCacheKey.get(staticCacheKey);

    if (staticLibraryDefinitions === undefined) {
        staticLibraryDefinitions = createStaticLibraryDefinitions(staticLibraryDefinitionCollection);
        staticDefinitionsByCacheKey.set(staticCacheKey, staticLibraryDefinitions);
    }

    const library: PQLS.Library.ILibrary = createLibraryWithDefinitions(
        staticLibraryDefinitions,
        dynamicLibraryDefinitionCollection,
    );

    libraryByCacheKey.set(cacheKey, library);

    return library;
}

export function getLibrary(cacheKey: string): PQLS.Library.ILibrary | undefined {
    return libraryByCacheKey.get(cacheKey);
}

const libraryByCacheKey: Map<string, PQLS.Library.ILibrary> = new Map();
const staticDefinitionsByCacheKey: Map<string, ReadonlyMap<string, PQLS.Library.TLibraryDefinition>> = new Map();
