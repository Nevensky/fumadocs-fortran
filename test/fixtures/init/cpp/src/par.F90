! The cpp names of every kind of conditional directive, and OpenMP's !$ lines, for init (test/init.test.mjs).
module par
#ifdef _OPENACC
  use openacc
#endif
#if defined(USE_MPI) && !defined(__CUDA)
  use mpi
#elif defined MPI
  use mpi_f08
#endif
#ifndef DEBUG
  implicit none
#endif
#if MAXRANK > 3 \
    && defined(USE_GPU)
  integer, parameter :: rank_max = 4
#endif
# if HAVE_MPI /* a comment's NOT_A_NAME */
  integer :: comm
# endif
#define LOCAL_FLAG
#ifdef LOCAL_FLAG
  logical :: flag
#endif
#if __GFORTRAN__ && 0x1F // a comment's ALSO_NOT_A_NAME
  integer :: gnu
#endif
contains
  subroutine work()
    !$ use omp_lib
    !$omp parallel
    !$ print *, omp_get_thread_num()
    !$omp end parallel
  end subroutine work
end module par
