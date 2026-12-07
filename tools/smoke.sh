#!/usr/bin/env bash
B=http://localhost:8080/api/v1
WS=01M6SDBBYFAVHWM8MWSV60TTR7
A='Accept: application/json'
TOKEN=$(curl -s -H "$A" -H 'Content-Type: application/json' $B/auth/login \
  -d "{\"email\":\"ahmed.mo.abubakr@gmail.com\",\"password\":\"$1\"}" \
  | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d).token||"")}catch(e){console.log("")}})')
[ -n "$TOKEN" ] || { echo "login failed"; exit 1; }
H="Authorization: Bearer $TOKEN"
echo "--- import"; R=$(curl -s -H "$A" -H "$H" -F file=@packages/schema/fixtures/v1_sample.json "$B/workspaces/$WS/projects/import"); echo "$R" | head -c 500; echo
