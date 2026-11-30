# MTG typo model

Suggests a spelling correction for a Magic card title, character, or place using a card catalog you supply. Runs on Node.js 22 or later with no dependencies.

```sh
node run.mjs /path/to/catalog.json garuk
```

The catalog can be a JSON array of cards or an object with a `cards` array. Supply the cards your app can search. Each card needs a `name`. Scryfall-style `id`, `oracle_id`, `type_line`, and `card_faces` fields improve identity and name matching. Include `type_line` for legendary characters and places.

```js
import { createMtgCorrector } from './index.mjs';

const suggest = createMtgCorrector(cards);
const correction = suggest('garuk');
```

Build the corrector once per catalog and call it after ordinary search returns no results. It returns `null` or an object with a `suggestion`, a `kind` of `card` or `entity`, and an `id` for card suggestions. Pass `{ accepts: (name, id) => ... }` as the optional second argument to suppress suggestions excluded by active filters. An entity suggestion can match multiple cards, so its ID is omitted.

The code and model weights are [MIT licensed](LICENSE). The spelling dictionary incorporates SCOWL and retains its [third-party notices](LICENSE-SCOWL.txt).
