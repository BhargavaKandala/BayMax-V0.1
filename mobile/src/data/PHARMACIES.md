# India pharmacy directory

[pharmacies.json](pharmacies.json) is a separate, machine-readable derivative database, available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). The release contains 8,405 pharmacy features, 1,093 listed phone numbers and 136 explicit 24-hour flags. These are counts of mapped features. Nearby points and buildings can represent the same business.

## Sources and transformations

- The pharmacy extract came from a one-time [Overpass](https://overpass-api.de/) query against the OpenStreetMap India administrative area. The snapshot timestamp is `2026-12-31T04:07:06Z`. The app never queries Overpass. See the [public service guidelines](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html).
- Administrative labels use matching OSM feature IDs from the [HOT India health facilities export on HDX](https://data.humdata.org/dataset/hotosm_ind_health_facilities), snapshot 2026-10-09, with [geoBoundaries gbOpen](https://www.geoboundaries.org/) attribution. Labels may lag the pharmacy data. The app does not include the full health facility export.
- The [import script](../../scripts/build_pharmacies.py) selects pharmacy nodes and feature centres, rejects marked private or closed entries, cleans labels and keeps one compatible business telephone number. It recognises only explicit all-day tags. It never infers current opening status. Phone formatting does not verify ownership or availability.

Each row contains seven pipe-separated fields in order. The fields are the OSM object type and ID, latitude and longitude in hundred-thousandths of a degree, name, area, phone and 24-hour flag. Empty fields indicate missing data. The flag is `1` only for an explicit full-week schedule. The app constructs [Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) from the destination coordinates and checks phone syntax again before handing off to the dialer.

## Refresh a release

Use an approved current OSM snapshot or an occasional manual extract. For repeated exports, run your own instance. Keep raw inputs outside the published directory. The query below documents the selection used here.

```text
[out:json][timeout:120][maxsize:268435456];
area["ISO3166-1"="IN"]["boundary"="administrative"]["admin_level"="2"]->.india;
nwr["amenity"="pharmacy"](area.india);
out center;
```

Save the Overpass response and the HDX GeoJSON ZIP under `tmp`. From the repository root run the following.

```powershell
backend\.venv\Scripts\python.exe mobile/scripts/build_pharmacies.py tmp/india-pharmacies-osm.json tmp/hotosm_ind_health_geo.zip
npm.cmd --prefix mobile test
```

Review the feature counts, missing data, changes to source licences and sample results before publishing a new snapshot. Update the Wiki, verify the combined filters, rebuild the web app and both Android packages. The app reads the snapshot date directly from the file.

## Sprint 14 checksums

| Input or output | SHA-256 |
| --- | --- |
| Overpass response | `0E756D2713AA66CEA4B00DE8D213B27ADCA397F288CEE9762C2DE88D7D874A53` |
| HDX archive | `5B2C036798554A5842B66DBBD88F98D4561269A5E05DE377513FD6454F6DEFF3` |
| Published directory | `7EA971DEF90170DF479D89F969B659C2B5623F26B1F83194FC7E8DB8892B6DAC` |
