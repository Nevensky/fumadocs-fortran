!$omp requires unified_shared_memory
!> One of each thing the model records, for test/ir.test.mjs: every field of schema/ir-1.json is written for
!! these files (some only with the explain option, USE_MPI defined, or every branch kept). Lines marked
!! "not Fortran" give fields that only code no compiler takes has.
module every_field
  use, intrinsic :: iso_fortran_env, only: wp => real64, int32
  use other_mod, local_name => remote_name
#ifdef USE_MPI
  use mpi_f08
#endif
  implicit none
  private
  public :: shape_t, colour, apply, origin, count_c

  !> The working precision.
  integer, parameter :: dp = kind(1.0d0)
  real(dp), pointer :: origin(:) => null()
  real, codimension[*] :: total
  integer :: count_c = 0 !! how many, on the line of its declaration
  ! not Fortran: intent, optional and value belong to dummy arguments
  real, intent(in), optional, value :: misplaced
  parameter (limit = 10)
  common /blk/ a, b
  namelist /nml/ count_c, total
#ifdef USE_MPI
  type(mpi_comm) :: world
#endif
  include 'every-field.inc'
  integer :: counter

  !> A shape,
  !! over two lines.
  type, abstract :: shape_t
    real(dp) :: centre(2) = 0.0_dp
    type(shape_t), pointer :: next => null()
  contains
    procedure(area_i), deferred :: area
    procedure, pass(self), non_overridable :: describe => shape_describe
    procedure, nopass :: count_all
    procedure, pass :: touch => shape_touch
    generic :: info => describe, touch
    final :: shape_final
  end type shape_t

  type :: matrix(k, n)
    integer, kind :: k = kind(1.0) !! its kind
    integer, len :: n
    real(k) :: values(n, n)
  end type matrix

  type, bind(c) :: c_point
    sequence
    real :: x, y
  end type c_point

  type, extends(shape_t) :: circle_t
    real(dp) :: radius
  end type circle_t

  enum, bind(c)
    enumerator :: red = 1, green !! the colours of C
  end enum

  enumeration type :: colour
    enumerator :: cyan, magenta
  end enumeration type colour

  !> A generic, by an interface block.
  interface norm
    module procedure norm_real
  end interface norm

  interface operator(+)
    module procedure add_shapes
  end interface

  interface assignment(=)
    module procedure assign_shape
  end interface

  interface write(formatted)
    module procedure write_shape
  end interface

  abstract interface
    !> The area of a shape.
    pure real(dp) function area_i(self)
      import :: shape_t, dp
      class(shape_t), intent(in) :: self
    end function area_i
    subroutine sub_i(k)
      integer, intent(in) :: k
    end subroutine sub_i
  end interface

  interface
    subroutine external_one(x)
      real, intent(inout) :: x
    end subroutine external_one
    module subroutine apply(s, n)
      class(shape_t), intent(inout) :: s
      integer, intent(in) :: n
    end subroutine apply
  end interface

  !> A generic, by a statement.
  generic :: scale => scale_real, scale_int

contains

  !> Pure and elemental, its result's type in its header.
  pure elemental real(dp) function norm_real(x) result(r)
    real(dp), intent(in) :: x !! the value
    r = abs(x)
  end function norm_real

  subroutine shape_describe(self, unit, opt, val, coarr, arr, m)
    class(shape_t), intent(in) :: self
    integer, intent(in) :: unit
    real, optional :: opt
    integer, value :: val
    real :: coarr[*]
    real, allocatable, intent(out) :: arr(:)
    type(matrix(k=4, n=*)), intent(in) :: m
#ifdef DOUBLE
    double precision, intent(in) :: dbl
#endif
  end subroutine shape_describe

  subroutine with_cond(a, b)
    real :: a
#ifdef DOUBLE
    double precision :: b
#else
    real :: b
#endif
  end subroutine with_cond

  recursive subroutine caller(n)
    integer, intent(in) :: n
    procedure(sub_i), pointer :: sp
    real :: y
    integer :: i
    !$omp parallel do &
    !$omp& private(i)
    do i = 1, n
      y = compute(i)
    end do
    !$omp end parallel do
    !dir$ ivdep
    call sp(n)
#ifdef USE_MPI
    call mpi_barrier(world)
    !$acc wait
#endif
    sync all
    !> in the code, so it documents nothing
    y = 0
    y = 1 !> a before-mark trailing a statement
  contains
    subroutine inner()
    end subroutine inner
  end subroutine caller

  subroutine c_side(x) bind(c, name="c_side_")
    real, value :: x
  end subroutine c_side

  !!=====================================
  !!=====================================
  !!$omp parallel
end module every_field

submodule (every_field) every_impl
contains
  module procedure apply
    s%centre = s%centre + n
  end procedure apply
end submodule every_impl

submodule (every_field:every_impl) every_deeper
end submodule every_deeper

!> Typed by the implicit rules.
subroutine loose(a)
end subroutine loose

subroutine strict(z)
  implicit none
end subroutine strict

! not Fortran: a dummy argument has no initial value
subroutine odd(p)
  real, pointer :: p => null()
end subroutine odd

block data init_blk
  common /blk2/ q
end block data init_blk

#include "nowhere.h"
