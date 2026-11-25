// The share profiles for this flow, most specific first. The first match wins
// for sharing; every profile's `modules` hook feeds the folder step, so a mixed
// repo (a .NET solution beside a web app) shows both kinds of module.
//
// To drop a profile: delete its file here and its import + array entry below.
// To add one: copy a file, change `match`, `items` and `modules`.
import expo from "./expo.js";
import dotnet from "./dotnet-profile.js";
import web from "./web.js";

export const profiles = [expo, dotnet, web];
