export type CountVisitProps = {
    /** True for a signed-in admin: never counted, and remembered in this browser after signing out. */
    exclude?: boolean;
    /** Where visitHandler answers. Default "/api/visit". */
    endpoint?: string;
};
/**
 * Put once in the root layout. Sends one visit when a person first moves, taps, scrolls or types,
 * then one page view per page they move to. Renders nothing. `?count=off` on any page keeps this
 * browser out for good; `?count=on` lets it back in.
 */
export declare function CountVisit({ exclude, endpoint }: CountVisitProps): null;
