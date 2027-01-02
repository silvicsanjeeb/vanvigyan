---
title: Deforestation Scanner
weight: 4
category: Satellite analysis
icon: tree
summary: Compare Sentinel-2 satellite images from two years and map possible tree canopy loss, right in the browser. Opens on Hetauda and works for any area you choose.
authors:
  - aryan-gupta
keywords:
  - Forest Change Monitoring
  - Remote Sensing
  - Sentinel-2
embed: "https://deforestation-scanner.tech/#workspace?scan=85.00,27.38,85.08,27.45,2017,2024,10,12,20,20,0.5,0.22,200,0,1"
coords: Opens on Hetauda · Sentinel-2 · 2017 onwards
---

Developed by [Aryan Gupta](/authors/aryan-gupta/) and shared here as an external app. The [source code](https://github.com/Aryan2739/DEFORESTATION-SCANNER) is open under the MIT licence.

The scanner compares satellite images of the same place from two years and highlights where tree canopy may have been lost. The analysis runs on your own device, with no sign-in. For the best view, open it in full screen or in a new tab.

## How to use it

- **Choose an area.** The app opens on Hetauda. Search for a place, enter coordinates, or draw a rectangle on the map.
- **Choose two years**, from 2017 onwards. The app compares the same months in both years. You can change the months under **Expert settings**.
- **Select Run analysis.** Our test scan of Hetauda took about a minute and a half. Larger areas and slower connections can take longer.
- **Compare the images.** Check each highlighted patch against the before and after pictures.
- **Save your results** as a PDF report, or as image, table (CSV) or map (GeoJSON) files.

The largest area you can scan depends on the level of detail: 150 km² at 10 m, 500 km² at 20 m and 900 km² at 40 m.

## Reading the results

Treat the results as **possible canopy loss** to check further. They do not prove deforestation.

- **Canopy is judged by greenness.** Crops, orchards and town trees can be counted as canopy, so some highlighted patches may lie outside forest.
- **Leaf fall, fire and harvest can look like clearing.** In Sal and other deciduous forests, avoid the dry, leafless months.
- **Low, Moderate and High** describe how strong the satellite signal is. They are not probabilities.
- **The Hansen match** shows how far the result agrees with another global forest-loss map. It does not measure accuracy.
- **The CO₂ figure is only illustrative.** By default it assumes 200 tonnes of biomass per hectare everywhere.

Check important findings in the field or with higher-resolution images before using them in a report or decision.

## How it works

The app takes the clearest Sentinel-2 images from the chosen months, masks clouds and shadows, and combines them into one image for each year. It then measures two things: greenness (NDVI) and a moisture-sensitive index (NBR). A patch is highlighted when both fall sharply between the two years. The rules are fixed thresholds, not artificial intelligence. The developer's [methodology page](https://deforestation-scanner.tech/docs/methodology.html) gives the full details.

## Data and privacy

- **Satellite images:** contains modified Copernicus Sentinel data, accessed through AWS Earth Search.
- **Reference map:** Hansen Global Forest Change, University of Maryland, CC BY 4.0.
- **Background map:** Esri World Imagery and OpenStreetMap contributors.

The app is hosted by its developer, not by VanVigyan. The area you scan and any place name you search are sent to the outside services that supply the data. See the developer's [privacy page](https://deforestation-scanner.tech/docs/privacy.html).
