
FROM node:22-alpine

WORKDIR /app

# Install wget
RUN apk add --no-cache wget

# Download server.js directly from GitHub
RUN wget -O server.js \
    https://raw.githubusercontent.com/fnnyh8041-svg/vpn-gateway/refs/heads/main/server.js

# Install Express
RUN npm install express

# Expose VPN Gateway port
EXPOSE 8080

# Start Node.js server
CMD ["node", "server.js"]
