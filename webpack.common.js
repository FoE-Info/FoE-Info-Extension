const fs = require('node:fs');
const path = require('node:path');
const webpack = require('webpack');
const CopyPlugin = require('copy-webpack-plugin');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

class HtmlTemplatePlugin {
  constructor({ title, filename, template, chunks = [] }) {
    this.title = title;
    this.filename = filename;
    this.template = template;
    this.chunks = chunks;
  }

  apply(compiler) {
    const { RawSource } = compiler.webpack.sources;
    const { Compilation } = compiler.webpack;
    const templatePath = path.resolve(__dirname, this.template);

    compiler.hooks.thisCompilation.tap('HtmlTemplatePlugin', (compilation) => {
      compilation.hooks.processAssets.tap(
        {
          name: 'HtmlTemplatePlugin',
          stage: Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
        },
        () => {
          compilation.fileDependencies.add(templatePath);

          const rawPublicPath = compilation.outputOptions.publicPath;
          const publicPath =
            typeof rawPublicPath === 'string' && rawPublicPath !== 'auto' ?
              rawPublicPath
            : '/';
          const prefix =
            publicPath.endsWith('/') ? publicPath : `${publicPath}/`;

          const scripts = [];
          const styles = [];
          const seen = new Set();

          for (const chunkName of this.chunks) {
            const entrypoint = compilation.entrypoints.get(chunkName);
            if (!entrypoint) continue;
            for (const file of entrypoint.getFiles()) {
              if (file.endsWith('.map') || file.includes('.hot-update.')) {
                continue;
              }
              if (seen.has(file)) continue;
              seen.add(file);
              const href = escapeHtml(`${prefix}${file}`);
              if (file.endsWith('.js')) {
                scripts.push(`<script defer src="${href}"></script>`);
              } else if (file.endsWith('.css')) {
                styles.push(`<link href="${href}" rel="stylesheet">`);
              }
            }
          }

          const escapedTitle = escapeHtml(this.title);
          let html = fs
            .readFileSync(templatePath, 'utf8')
            .replaceAll(
              '<%= htmlWebpackPlugin.options.title %>',
              () => escapedTitle,
            );

          const tags = [...scripts, ...styles].join('');
          if (tags) {
            if (!/<\/head>/i.test(html)) {
              throw new Error(
                `HtmlTemplatePlugin: missing </head> in ${this.template}`,
              );
            }
            html = html.replace(/<\/head>/i, () => `${tags}</head>`);
          }

          compilation.emitAsset(this.filename, new RawSource(html));
        },
      );
    });
  }
}

module.exports = {
  entry: {
    app: './src/js/index.mjs',
    options: './src/js/options.js',
    devtools: './src/js/devtools.mjs',
    popup: './src/js/popup.mjs',
    xhrInterceptor: './src/js/protocol/xhrInterceptor.js',
    contentBridge: './src/js/protocol/contentBridge.mjs',
  },
  output: {
    clean: true,
    filename: '[name].js',
    chunkFilename: '[name].chunk.js',
    publicPath: '/',
  },
  module: {
    rules: [
      {
        test: /\.ts$/,
        exclude: /node_modules/,
        use: [
          {
            loader: 'ts-loader',
            options: {
              transpileOnly: true,
            },
          },
        ],
      },
      {
        test: /\.js$/,
        exclude: /node_modules/,
        type: 'javascript/auto',
      },
      {
        test: /\.(png|svg|jpg|jpeg|gif)$/i,
        type: 'asset/resource',
        generator: {
          filename: 'images/[name][ext]',
        },
      },
      {
        test: /\.(woff|woff2|eot|ttf|otf)$/i,
        type: 'asset/resource',
        generator: {
          filename: 'fonts/[name][ext]',
        },
      },
    ],
  },
  plugins: [
    new webpack.ProvidePlugin({
      browser: 'webextension-polyfill',
    }),
    new webpack.ProgressPlugin(),
    new HtmlTemplatePlugin({
      title: 'FoE-Info',
      filename: 'panel.html',
      template: './src/chrome/panel.html',
      chunks: ['app'],
    }),
    new HtmlTemplatePlugin({
      title: 'FoE-Info Options',
      filename: 'options.html',
      template: './src/chrome/options.html',
      chunks: ['options'],
    }),
    new HtmlTemplatePlugin({
      title: 'FoE-Info Popup',
      filename: 'popup.html',
      template: './src/chrome/popup.html',
      chunks: ['popup'],
    }),
    new HtmlTemplatePlugin({
      title: 'FoE-Info DevTools',
      filename: 'devtools.html',
      template: './src/chrome/devtools.html',
      chunks: ['devtools'],
    }),
    new CopyPlugin({
      patterns: [
        { from: './src/chrome/langBootstrap.js', to: 'langBootstrap.js' },
        { from: './src/i18n', to: 'i18n' },
        { from: './src/icons/common', to: 'icons' },
        { from: './src/icons/foe-info', to: 'icons' },
        { from: './src/images', to: 'images', noErrorOnMissing: true },
        {
          from: './src/images/logo90.png',
          to: 'icons/logo90.png',
          noErrorOnMissing: true,
        },
      ],
    }),
  ],
  resolve: {
    extensions: ['.ts', '.js', '.mjs', '.cjs', '.json'],
    fallback: {
      fs: false,
    },
  },
};
