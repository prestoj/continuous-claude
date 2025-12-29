FROM oven/bun:1

WORKDIR /app

# Install common tools Claude might want to use
RUN apt-get update && apt-get install -y \
    git \
    curl \
    wget \
    vim \
    jq \
    tree \
    htop \
    && rm -rf /var/lib/apt/lists/*

# Copy package files and install dependencies
COPY package.json ./
RUN bun install

# Copy template files (these are the starting point)
COPY server.ts ./template/
COPY public ./template/public

# Create workspace directory
RUN mkdir -p /app/workspace

# Entrypoint copies template to workspace on first run
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 3000

ENTRYPOINT ["/entrypoint.sh"]
CMD ["bun", "run", "--hot", "/app/workspace/server.ts"]
