import {PB_URL} from "./constantes.ts";

export const MAX_SKIN_BYTES = 65536;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MOJANG_PROFILE_URL = "https://sessionserver.mojang.com/session/minecraft/profile/";
const MOJANG_TEXTURES_HOST = "textures.minecraft.net";
const TIMEOUT_MS = 10_000;

type TexturePlayer = { id: string; playername?: string };

function warn(label: string, player: TexturePlayer, reason: string): null {
    console.warn(`[${label}] ${player.playername ?? player.id}: ${reason}`);
    return null;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

// Télécharge une texture PNG de 64 px de large et la convertit en data URL ; lève une erreur si elle est invalide
async function downloadTexture(url: string, heights: number[], fetcher: typeof fetch): Promise<string> {
    const response = await fetcher(url, {signal: AbortSignal.timeout(TIMEOUT_MS)});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_SKIN_BYTES) throw new Error(`fichier trop gros (${bytes.length} octets)`);
    if (bytes.length < 24 || !PNG_SIGNATURE.every((b, i) => bytes[i] === b)) {
        throw new Error("pas un PNG");
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    if (width !== 64 || !heights.includes(height)) {
        throw new Error(`dimensions invalides (${width}x${height})`);
    }

    return `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
}

export async function fetchSkinDataUrl(
    player: TexturePlayer & { collectionId?: string; skin?: string },
    fetcher: typeof fetch = fetch,
): Promise<string | null> {
    if (!player.skin || !player.collectionId) return null;

    try {
        const url = `${PB_URL}/api/files/${player.collectionId}/${player.id}/${player.skin}`;
        return await downloadTexture(url, [64, 32], fetcher);
    } catch (error) {
        return warn("skin3d", player, `texture indisponible (${errorMessage(error)})`);
    }
}

// Cape Mojang active du joueur, lue dans son profil public ; null s'il n'en porte pas
export async function fetchCapeDataUrl(
    player: TexturePlayer & { account_id: string },
    fetcher: typeof fetch = fetch,
): Promise<string | null> {
    const uuid = player.account_id.replace(/-/g, "");
    if (!/^[0-9a-f]{32}$/i.test(uuid)) return null;

    try {
        const response = await fetcher(MOJANG_PROFILE_URL + uuid, {signal: AbortSignal.timeout(TIMEOUT_MS)});
        // Compte inconnu de Mojang (supprimé, ou joueur hors ligne)
        if (response.status === 204 || response.status === 404) return null;
        if (!response.ok) throw new Error(`profil Mojang : HTTP ${response.status}`);

        const profile = await response.json() as { properties?: { name: string; value: string }[] };
        const property = profile.properties?.find((p) => p.name === "textures");
        if (!property) return null;

        const payload = JSON.parse(Buffer.from(property.value, "base64").toString("utf8")) as {
            textures?: { CAPE?: { url: string } };
        };
        const capeUrl = payload.textures?.CAPE?.url;
        if (!capeUrl) return null;

        // Mojang donne des URL en http
        const url = new URL(capeUrl);
        if (url.hostname !== MOJANG_TEXTURES_HOST) throw new Error(`hôte inattendu (${url.hostname})`);
        url.protocol = "https:";

        return await downloadTexture(url.href, [32], fetcher);
    } catch (error) {
        return warn("cape3d", player, `cape indisponible (${errorMessage(error)})`);
    }
}
