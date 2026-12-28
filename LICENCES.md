# Licences

SimSG is an independent project. No agency or company named here endorses it.

The program code in `game/` and `pipeline/` was written for this project. The map data and the people come from the sources below, under their own licences.

## OpenStreetMap, through Geofabrik (Malaysia, Singapore and Brunei extract)

- Licence: Open Database License (ODbL) 1.0
- Credit: © OpenStreetMap contributors
- Source: https://download.geofabrik.de/asia/malaysia-singapore-brunei.html
- Note: If the game is published, the OSM-based map database must be offered under the ODbL.

## LTA DataMall geospatial layers

- Licence: Singapore Open Data Licence
- Credit: Contains information from LTA DataMall, made available by the Land Transport Authority under the terms of the Singapore Open Data Licence.
- Source: https://datamall.lta.gov.sg/content/datamall/en/static-data.html

## LTA bus stops and service order, through the sgbusdata project

- Licence: LTA DataMall terms (data), MIT (the project's code)
- Credit: Bus data © Land Transport Authority, via LTA DataMall.
- Source: https://github.com/cheeaun/sgbusdata
- Note: Only stops and stop order are used. The project's route line shapes are NOT used, because some come from OneMap and Citymapper.

## HDB Existing Building and HDB Property Information

- Licence: Singapore Open Data Licence
- Credit: Contains information from HDB datasets on data.gov.sg, made available under the terms of the Singapore Open Data Licence.
- Source: https://data.gov.sg/datasets/d_16b157c52ed637edd6ba1232e026258d/view

## URA Master Plan 2025: land use, buildings and planning area boundary

- Licence: Singapore Open Data Licence
- Credit: Contains information from URA Master Plan 2025 datasets on data.gov.sg, made available under the terms of the Singapore Open Data Licence.
- Source: https://data.gov.sg/datasets/d_a8c3546b26712e35021f3a681d0353ae/view

## Copernicus DEM GLO-30 ground heights

- Licence: Licence for the use of the Copernicus WorldDEM-30
- Credit: Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
- Source: https://registry.opendata.aws/copernicus-dem/
- Note: Copy the exact notice from the licence PDF again before publishing.

## Wikipedia: List of tallest buildings in Singapore

- Licence: Creative Commons Attribution-ShareAlike 4.0 (page). Only plain facts are used: name, height, floors, year
- Credit: Heights and floors of tall buildings: Wikipedia contributors.
- Source: https://en.wikipedia.org/wiki/List_of_tallest_buildings_in_Singapore
- Note: Kept as data/tall_buildings.csv, which is shared under the same licence as the page.

## The Bukits of Singapore: two measured summits of Bukit Timah

- Licence: Two plain facts (heights), with credit. No text or picture is copied
- Credit: Heights of the west and south summits of Bukit Timah: The Bukits of Singapore.
- Source: https://sites.google.com/view/sgbukits/home
- Note: Kept as data/hills.csv.

## Microsoft Rocketbox Avatar Library

- Licence: MIT
- Credit: Microsoft Rocketbox Avatar Library, © Microsoft Corporation, MIT licence.
- Source: https://github.com/microsoft/Microsoft-Rocketbox
- Note: 27 people and 7 movements, made smaller for the browser. Clothes are recoloured. The licence text is in tools/people/ROCKETBOX_LICENSE.md.

## LTA Annual Vehicle Statistics 2025: cars, buses and goods vehicles by make

- Licence: Singapore Open Data Licence (the same tables are on data.gov.sg)
- Credit: Vehicle numbers by make: Land Transport Authority, Annual Vehicle Statistics 2025.
- Source: https://www.lta.gov.sg/content/ltagov/en/who_we_are/statistics_and_publications/statistics.html
- Note: Tables MVP01-6 and MVP01-11. Only the numbers and the names of the makes are used, as words. The shapes of the cars and buses are this project's own, without badges. This project has no link to any of these makers.

## Public Transport Council: bus and train fares from 26 December 2026

- Licence: Public facts (a fare table)
- Credit: Fares: Public Transport Council.
- Source: https://www.ptc.gov.sg/

## Civil Aviation Authority of Singapore: fees for passengers who leave from Changi Airport

- Licence: Public facts (amounts and dates)
- Credit: Fees: Civil Aviation Authority of Singapore.
- Source: https://www.caas.gov.sg/
- Note: S$65.20 until 31 March 2027, then S$70.20. The levy for greener fuel from 1 January 2027 was read in The MileLion, 4 September 2026.

## Entry rules for Singaporeans: Ministry of Foreign Affairs of Singapore, Embassy of Japan in Singapore

- Licence: Public facts
- Credit: Entry rules: Ministry of Foreign Affairs of Singapore; Embassy of Japan in Singapore (https://www.sg.emb-japan.go.jp/).
- Source: https://www.mfa.gov.sg/
- Note: 30 days in Malaysia and 90 days in Japan without a visa. A game is no travel advice: ask the authorities before a real journey.

## National Parks Board: boats to Pulau Ubin

- Licence: Public facts
- Credit: Pulau Ubin: National Parks Board.
- Source: https://www.nparks.gov.sg/
- Note: Fare and hours of the bumboat. Days and fares of the ferries to St John's Island, Kusu and Desaru are those the operators published in December 2026.

## three.js

- Licence: MIT
- Credit: three.js, © three.js authors, MIT licence.
- Source: https://threejs.org

## Only used to compare, not part of the game

- RailRouter SG station list (Data belongs to LTA, data.gov.sg, SMRT and SBS Transit)
- NUS Urban Analytics Lab, 3D HDB models (MIT License (code and data repository))

## The map database

The map in `map_tiles/`, `city_data/`, `index.html` and `map.html` is derived from OpenStreetMap. That part is available under the Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors.
