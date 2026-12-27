@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title SG Sim Mako - map data

echo.
echo  SG Sim Mako: map data
echo  ---------------------
echo  This downloads free, open map files (about 700 MB) into the
echo  data\raw folder. They come only from these official places:
echo    download.geofabrik.de   OpenStreetMap roads, tracks, buildings
echo    data.gov.sg             HDB and URA layers
echo    copernicus-dem-30m.s3   ground heights
echo    datamall.lta.gov.sg     road layers (you click this one yourself)
echo.
echo  You can close this window at any time and run it again later.
echo  Files that are already finished are skipped.
echo.
pause

where curl.exe >nul 2>nul
if errorlevel 1 (
  echo  Windows is missing curl.exe, which is needed. Please tell Claude.
  pause
  exit /b 1
)

if not exist "data\raw\dem" mkdir "data\raw\dem"
if not exist "data\raw\lta" mkdir "data\raw\lta"
set "FAILED="

call :direct "region.osm.pbf" "https://download.geofabrik.de/asia/malaysia-singapore-brunei-latest.osm.pbf" "1 of 8  Roads and tracks, 244 MB"
call :direct "dem\N01_E103.tif" "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N01_00_E103_00_DEM/Copernicus_DSM_COG_10_N01_00_E103_00_DEM.tif" "2 of 8  Ground height west, 32 MB"
call :direct "dem\N01_E104.tif" "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N01_00_E104_00_DEM/Copernicus_DSM_COG_10_N01_00_E104_00_DEM.tif" "3 of 8  Ground height east, 12 MB"
call :gov "ura_boundary.geojson" "d_2cc750190544007400b2cfd5d7f53209" "4 of 8  Singapore outline, 2 MB"
call :gov "hdb_buildings.geojson" "d_16b157c52ed637edd6ba1232e026258d" "5 of 8  HDB blocks, 58 MB"
call :gov "ura_buildings.geojson" "d_255551acbbce32df735e14d62e067e4f" "6 of 8  Other buildings, 60 MB"
call :gov "ura_landuse.geojson" "d_a8c3546b26712e35021f3a681d0353ae" "7 of 8  Land use, 190 MB"
call :gov "hdb_property.csv" "d_17f5382f26140b1fdae0ba2ef6239d2f" "8 of 8  HDB storeys, 1 MB"

echo.
if exist "data\raw\lta\*.zip" goto :finish
echo  Last step: the official LTA road layers (about 100 MB).
echo  A web page will open now. Please click
echo      "Download All Static Datasets (ZIP, 100 MB)"
echo  and wait until the download has finished. Then come back here.
echo.
pause
start "" "https://datamall.lta.gov.sg/content/datamall/en/static-data.html"
echo  When the LTA download has finished:
pause
if exist "%USERPROFILE%\Downloads\Static_*.zip" move /y "%USERPROFILE%\Downloads\Static_*.zip" "data\raw\lta\" >nul
if not exist "data\raw\lta\*.zip" (
  echo.
  echo  I could not find the LTA ZIP in your Downloads folder.
  echo  Please move it into this folder yourself:  data\raw\lta
  set "FAILED=%FAILED% LTA"
)

:finish
echo.
if defined FAILED (
  echo  Not finished yet:%FAILED%
  echo  Please run this file again. If it fails twice, tell Claude which one.
) else (
  echo  All done. Please go back to Claude and type:  continue Part 1
)
echo.
pause
exit /b 0

rem ---- a file with a fixed address ----
:direct
if exist "data\raw\%~1" (
  echo  %~3 - already here
  exit /b 0
)
echo.
echo  %~3
del "data\raw\%~1.part" 2>nul
curl.exe -L --fail --retry 3 --retry-delay 5 -o "data\raw\%~1.part" "%~2"
if errorlevel 1 (
  set "FAILED=%FAILED% %~1"
  exit /b 1
)
move /y "data\raw\%~1.part" "data\raw\%~1" >nul
exit /b 0

rem ---- data.gov.sg: ask its download service for a link, then fetch it ----
rem ---- The service allows 5 requests a minute, so each one waits 15 seconds. ----
:gov
if exist "data\raw\%~1" (
  echo  %~3 - already here
  exit /b 0
)
echo.
echo  %~3
set "GOV_ID=%~2"
set "GOV_OUT=data\raw\%~1.part"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; try { $b='https://api-open.data.gov.sg/v1/public/api/datasets/'+$env:GOV_ID; if ($env:GOV_OUT -like '*.csv.part') { $null=Invoke-RestMethod ($b+'/initiate-download'); Start-Sleep 15 }; $u=$null; foreach ($i in 1..6) { $r=Invoke-RestMethod ($b+'/poll-download'); $u=$r.data.url; if ($u) { break }; Start-Sleep 15 }; if (-not $u) { throw 'no download link was given' }; & curl.exe -L --fail --retry 3 -o $env:GOV_OUT $u; $c=$LASTEXITCODE; Start-Sleep 15; exit $c } catch { Write-Host ('  Problem: '+$_); Start-Sleep 15; exit 1 }"
if errorlevel 1 (
  set "FAILED=%FAILED% %~1"
  exit /b 1
)
move /y "%GOV_OUT%" "data\raw\%~1" >nul
exit /b 0
