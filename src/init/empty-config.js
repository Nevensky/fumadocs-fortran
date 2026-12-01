// An empty configuration. init reads the layers below the config file it writes (fpm.toml with its [extra.ford], a
// FORD project file and the defaults) by naming this file as the config file, so that loadConfig reads no config file
// of the project's, not even one that --force replaces.
export default {};
