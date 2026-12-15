// Paths. DATA is the folder this process keeps its own state in.
// The gateway uses <root>/data; each client's app process is given its own
// folder (data/clients/<id>) through setDataDir() before anything else loads,
// so every client's outreach.json, Chrome profiles, thumbnails and log stay apart.
const fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'..');
let DATA=path.join(ROOT,'data');
fs.mkdirSync(DATA,{recursive:true});
function setDataDir(dir){const d=path.resolve(dir);fs.mkdirSync(d,{recursive:true});DATA=d;return d;}
function dataFile(name){return path.join(DATA,name);}
module.exports={ROOT,get DATA(){return DATA;},setDataDir,dataFile};
