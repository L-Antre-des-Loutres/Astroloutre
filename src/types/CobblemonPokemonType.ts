// Type d'un Pokémon (collection cobblemon_pokemon, remplie par Otternel : un enregistrement par Pokémon)
export type CobblemonPokemonType = {
    id: string;
    server: string;
    player: string;
    pokemon_uuid: string;
    // Ex : cobblemon:pikachu
    species: string;
    form: string;
    gender: string;
    nickname?: string;
    level: number;
    location: "party" | "pc";
    // Position dans l'équipe, de 1 à 6
    slot: number;
    // UUID du premier dresseur, ou un nom si ce n'est pas un joueur
    original_trainer: string;
    is_shiny: boolean;
    expand?: {
        server?: { id: string; name: string };
    };
};
