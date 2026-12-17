# Third-Party Notices

## Reklama5

Listings and listing data shown by this experiment come from Reklama5. The Reklama5 name, service,
API, listing content, and related trademarks belong to Reklama5 and their respective owners. They
are not covered by this repository's MIT license. See [`NOTICE.md`](./NOTICE.md) for the full
acknowledgment and thanks.

## Simple Icons

Brand marks under `public/logos/brands/*.svg` are derived from [Simple Icons](https://simpleicons.org/). The GitHub mark is also used for the link to the project's source repository.

- Source: <https://github.com/simple-icons/simple-icons> (icons fetched from <https://cdn.simpleicons.org/> and the Simple Icons npm package via jsDelivr, `https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/<slug>.svg`)
- License: [CC0 1.0 Universal (Public Domain Dedication)](https://creativecommons.org/publicdomain/zero/1.0/)
- Changes: only the icon `<path>` data was kept and reformatted into a minimal self-hosted monochrome SVG; a few especially detailed marks were coordinate-rounded with SVGO to stay under 4 KB.

### Trademarks

The brand names, logos, and icons are trademarks or registered trademarks of their respective owners. They are used here solely to identify the corresponding brand filter options in the listing taxonomy or, for the GitHub mark, to link to the project's source repository. Their inclusion does not imply any affiliation with, sponsorship by, or endorsement from the trademark owners.

## HEIC decoding (libheif-js / libheif)

HEIC/HEIF photos selected in the post-ad upload flow may be converted to JPEG in the browser by a lazily loaded, same-origin Web Worker that bundles [libheif-js](https://github.com/catdad-experiments/libheif-js), which packages [libheif](https://github.com/strukturag/libheif) compiled to WebAssembly.

- Package: `libheif-js@1.23.7` (unmodified `libheif-wasm/libheif-bundle.mjs` build, loaded on demand only after a HEIC/HEIF file is chosen)
- Source: <https://github.com/catdad-experiments/libheif-js> and <https://github.com/strukturag/libheif>
- License: [GNU Lesser General Public License v3.0 (LGPL-3.0)](https://www.gnu.org/licenses/lgpl-3.0.html)
- Use: decoding only; conversion, resizing, metadata stripping and JPEG encoding happen through the browser canvas API.

## Fonts

The Unbounded and Onest variable fonts are self-hosted through the `@fontsource-variable/*` packages
and are distributed under the [SIL Open Font License 1.1](https://openfontlicense.org/).

## Other dependencies

Runtime and development packages listed in `package.json` remain under their own licenses. See the
respective package metadata for details.
