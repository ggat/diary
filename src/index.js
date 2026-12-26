// The standalone backup build must never mount either diary editor.
if (process.env.REACT_APP_BACKUP_ONLY === "true") {
    require("./backup/index");
} else if (process.env.REACT_APP_MIGRATION_ONLY === "true") {
    require("./migration/index");
} else if (process.env.NODE_ENV === "development" && process.env.REACT_APP_PRIVATE_PREVIEW === "true") {
    require("./vault/preview");
} else if (process.env.NODE_ENV === "development" && process.env.REACT_APP_DIARY_EMULATOR === "true") {
    require("./vault/emulator");
} else {
    require("./diary");
}
