// Where the sites the registry links depart from its link rules, as their pages answered on 2026-12-10: a page they
// have answers 200, and one they lack 404, to HEAD and to GET, as scripts/links/check-external.mjs asks them each week.
// (intel.com answers Node.js so; a client it takes for a script gets 403 for either.) Two sites list their pages: every
// page of oneMKL's reference holds its whole table of contents, 1,801 pages, and libgomp's manual has an index. When
// the weekly check reports a link rule's page, look its routine up there, add it here, and build the registry again.

/**
 * oneMKL pages whose name is not the slug the rule gives (mklSlug in registry/read.mjs), by that slug: those of the
 * real and complex routines of a pair (orcsd and uncsd, sytd2 and hetd2), and those of the conversions, the timers,
 * sdsdot and chla_transtype, whose names the rule shortens wrongly.
 */
export const SHARED = {
  lapack: {
    dsdot: 'sdot', econd: 'second-dsecnd', hegs2: 'sygs2-hegs2', hetd2: 'sytd2-hetd2',
    'hla-transtype': 'chla-transtype', lag2c: 'zlag2c', lag2d: 'slag2d', lag2s: 'dlag2s', lag2z: 'clag2z',
    lanht: 'lanst-lanht', lanst: 'lanst-lanht', lat2c: 'zlat2c', lat2s: 'dlat2s', orbdb: 'orbdb-unbdb',
    orbdb1: 'orbdb1-unbdb1', orbdb2: 'orbdb2-unbdb2', orbdb3: 'orbdb3-unbdb3', orbdb4: 'orbdb4-unbdb4',
    orbdb5: 'orbdb5-unbdb5', orbdb6: 'orbdb6-unbdb6', orcsd: 'orcsd-uncsd', orcsd2by1: 'orcsd2by1-uncsd2by1',
    org2l: 'org2l-ung2l', org2r: 'org2r-ung2r', orgl2: 'orgl2-ungl2', orgr2: 'orgr2-ungr2', orm22: 'orm22-unm22',
    orm2l: 'orm2l-unm2l', orm2r: 'orm2r-unm2r', orml2: 'orml2-unml2', ormr2: 'ormr2-unmr2', ormr3: 'ormr3-unmr3',
    secnd: 'second-dsecnd', sygs2: 'sygs2-hegs2', sytd2: 'sytd2-hetd2', unbdb: 'orbdb-unbdb', unbdb1: 'orbdb1-unbdb1',
    unbdb2: 'orbdb2-unbdb2', unbdb3: 'orbdb3-unbdb3', unbdb4: 'orbdb4-unbdb4', unbdb5: 'orbdb5-unbdb5',
    unbdb6: 'orbdb6-unbdb6', uncsd: 'orcsd-uncsd', uncsd2by1: 'orcsd2by1-uncsd2by1', ung2l: 'org2l-ung2l',
    ung2r: 'org2r-ung2r', ungl2: 'orgl2-ungl2', ungr2: 'orgr2-ungr2', unm22: 'orm22-unm22', unm2l: 'orm2l-unm2l',
    unm2r: 'orm2r-unm2r', unml2: 'orml2-unml2', unmr2: 'ormr2-unmr2', unmr3: 'ormr3-unmr3',
  },
  scalapack: {
    'p-hegs2': 'p-sygs2-p-hegs2', 'p-hetd2': 'p-sytd2-p-hetd2', 'p-lanhe': 'p-lansy-p-lanhe',
    'p-lansy': 'p-lansy-p-lanhe', 'p-org2l': 'p-org2l-p-ung2l', 'p-org2r': 'p-org2r-p-ung2r',
    'p-orgl2': 'p-orgl2-p-ungl2', 'p-orgr2': 'p-orgr2-p-ungr2', 'p-orm2l': 'p-orm2l-p-unm2l',
    'p-orm2r': 'p-orm2r-p-unm2r', 'p-orml2': 'p-orml2-p-unml2', 'p-ormr2': 'p-ormr2-p-unmr2',
    'p-sygs2': 'p-sygs2-p-hegs2', 'p-sytd2': 'p-sytd2-p-hetd2', 'p-ung2l': 'p-org2l-p-ung2l',
    'p-ung2r': 'p-org2r-p-ung2r', 'p-ungl2': 'p-orgl2-p-ungl2', 'p-ungr2': 'p-orgr2-p-ungr2',
    'p-unm2l': 'p-orm2l-p-unm2l', 'p-unm2r': 'p-orm2r-p-unm2r', 'p-unml2': 'p-orml2-p-unml2',
    'p-unmr2': 'p-ormr2-p-unmr2',
  },
};

/**
 * Pages a link rule names and the site lacks, by registry file and provider: the links are left out, so that a card
 * falls back to the default provider's page. mkl: slugs; netlib: source files, whose member pages exist; libgomp:
 * routines and environment variables that GCC's manual does not document (its index lists those it does).
 */
export const MISSING = {
  lapack: {
    mkl: [
      'gedmd', 'gedmdq', 'gegs', 'gegv', 'gelqs', 'gelsx', 'geqp3rk', 'geqrs', 'gesvdq', 'getsqrhrt', 'hb2st-kernels',
      'hbev-2stage', 'hbevd-2stage', 'hbevx-2stage', 'heev-2stage', 'heevd-2stage', 'heevr-2stage', 'heevx-2stage',
      'hegv-2stage', 'hesv-aa-2stage', 'hetf2-rk', 'hetrd-2stage', 'hetrd-hb2st', 'hetrd-he2hb', 'hetrf-aa-2stage',
      'hetri-3x', 'hetrs-aa-2stage', 'ilaenv2stage', 'iparam2stage', 'lahef-rk', 'laorhr-col-getrfnp',
      'laorhr-col-getrfnp2', 'laqp2rk', 'laqp3rk', 'laqz1', 'laqz2', 'laqz3', 'laqz4', 'larf1f', 'larf1l',
      'larfb-gett', 'larmm', 'lasyf-rk', 'latzm', 'launhr-col-getrfnp', 'launhr-col-getrfnp2', 'orgtsqr',
      'orgtsqr-row', 'orhr-col', 'roundup-lwork', 'sb2st-kernels', 'sbev-2stage', 'sbevd-2stage', 'sbevx-2stage',
      'syconvf', 'syconvf-rook', 'syev-2stage', 'syevd-2stage', 'syevr-2stage', 'syevx-2stage', 'sygv-2stage',
      'sysv-aa-2stage', 'sytf2-rk', 'sytrd-2stage', 'sytrd-sb2st', 'sytrd-sy2sb', 'sytrf-aa-2stage', 'sytri-3x',
      'sytrs-aa-2stage', 'tzrqf', 'ungtsqr', 'ungtsqr-row', 'unhr-col',
    ],
    netlib: [
      'clarfy.f', 'dlarfy.f', 'dtplqt.f', 'ilaenv.f', 'slarfy.f', 'stplqt.f', 'xerbla.f', 'zlarfy.f',
    ],
  },
  scalapack: {
    mkl: [
      'p-hettrd', 'p-laebz', 'p-laecv', 'p-laed0', 'p-laed1', 'p-laed2', 'p-laed3', 'p-laedz', 'p-laiectb',
      'p-laiectl', 'p-lamr1d', 'p-lapdct', 'p-lattrs', 'p-syttrd',
    ],
  },
  openmp: {
    libgomp: [
      'OMP_AVAILABLE_DEVICES', 'OMP_DEBUG', 'OMP_THREADS_RESERVE', 'OMP_TOOL', 'OMP_TOOL_LIBRARIES',
      'OMP_TOOL_VERBOSE_INIT', 'omp_ancestor_is_free_agent', 'omp_capture_affinity', 'omp_destroy_mempartition',
      'omp_destroy_mempartitioner', 'omp_display_affinity', 'omp_get_affinity_format', 'omp_get_device_allocator',
      'omp_get_device_and_host_allocator', 'omp_get_device_and_host_memspace', 'omp_get_device_memspace',
      'omp_get_devices_all_allocator', 'omp_get_devices_all_memspace', 'omp_get_devices_allocator',
      'omp_get_devices_and_host_allocator', 'omp_get_devices_and_host_memspace', 'omp_get_devices_memspace',
      'omp_get_dyn_gprivate_memspace', 'omp_get_dyn_gprivate_nofb_ptr', 'omp_get_dyn_gprivate_ptr',
      'omp_get_dyn_gprivate_size', 'omp_get_filtered_devices', 'omp_get_max_progress_width',
      'omp_get_memspace_num_resources', 'omp_get_memspace_pagesize', 'omp_get_num_places',
      'omp_get_partition_num_places', 'omp_get_partition_place_nums', 'omp_get_place_num', 'omp_get_place_num_procs',
      'omp_get_place_proc_ids', 'omp_get_submemspace', 'omp_init_lock_with_hint', 'omp_init_mempartition',
      'omp_init_mempartitioner', 'omp_init_nest_lock_with_hint', 'omp_is_free_agent',
      'omp_mempartition_get_user_data', 'omp_mempartition_set_part', 'omp_set_affinity_format',
    ],
  },
  openacc: {
    libgomp: [
      'acc_async_test_all_device', 'acc_async_test_device', 'acc_attach_async', 'acc_copyin_async',
      'acc_copyout_async', 'acc_copyout_finalize', 'acc_copyout_finalize_async', 'acc_create_async',
      'acc_delete_async', 'acc_delete_finalize', 'acc_delete_finalize_async', 'acc_detach_async',
      'acc_detach_finalize', 'acc_detach_finalize_async', 'acc_get_default_async', 'acc_get_property_string',
      'acc_init_device', 'acc_memcpy_d2d', 'acc_memcpy_d2d_async', 'acc_memcpy_device_async',
      'acc_memcpy_from_device_async', 'acc_memcpy_to_device_async', 'acc_pcopyin', 'acc_pcreate',
      'acc_set_default_async', 'acc_shutdown_device', 'acc_update_device_async', 'acc_update_self_async',
      'acc_wait_all_device', 'acc_wait_all_device_async', 'acc_wait_any', 'acc_wait_any_device', 'acc_wait_device',
      'acc_wait_device_async',
    ],
  },
};
