module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '..',
  testRegex: 'test/.*\\.e2e-spec\\.ts$',
  setupFiles: ['<rootDir>/test/setup-env.js'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  testTimeout: 120000,
};
