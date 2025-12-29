#!/bin/bash

# If workspace is empty or doesn't have server.ts, copy template files
if [ ! -f /app/workspace/server.ts ]; then
    echo "Initializing workspace from template..."
    cp -r /app/template/* /app/workspace/
    echo "Workspace initialized!"
fi

# Run the command passed to the container
exec "$@"
