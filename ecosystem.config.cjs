/**
 * pm2 ecosystem for Render: runs API server + pg-boss worker in one container.
 * Started by pm2-runtime so Docker receives clean logs and correct exit codes.
 */
module.exports = {
  apps: [
    {
      name: "api",
      script: "node_modules/.bin/tsx",
      args: "apps/api/src/index.ts",
      cwd: "/app",
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      watch: false,
      env: { NODE_ENV: "production" },
    },
    {
      name: "worker",
      script: "node_modules/.bin/tsx",
      args: "apps/api/src/worker.ts",
      cwd: "/app",
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      watch: false,
      env: { NODE_ENV: "production" },
    },
  ],
};
